"use client";

// 사이다 화면(로그인 뒤 첫 화면). 넓은 화면: 왼쪽 사이다와 대화 + 오른쪽 팀 현황. 휴대폰: 대화 + 요약 카드("팀 현황 보기").
// 예전 '내 화면'의 내 업무·요청은 사이다가 대화로 알려 준다(숫자는 데이터에서만, AI 없음).
// 정식 화면과 /demo가 같은 부품을 쓴다(데이터 통로만 다름, lib/client/source.tsx).
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUp, Bell, Repeat, Shuffle, CalendarCheck, FileCheck2, FileUp, HeartHandshake, MessageCircleQuestion, Paperclip, Volume2, VolumeX } from "lucide-react";
import { LiveSaida } from "@/components/saida/LiveSaida";
import { api, json } from "@/lib/client/teams";
import { armSound, play, setSoundOn, soundOn } from "@/lib/client/sound";
import { moodFor } from "@/lib/saida/mood";
import { DEMO_TODAY } from "@/lib/demo/board";
import { TeamPanel } from "@/components/team/TeamPanel";
import { GiveFlow, type GiveResult } from "@/components/saida/GiveFlow";
import { ReviewCards, type Ex } from "@/components/saida/ReviewCards";
import { DEMO_LETTER_TEXT, LetterBar, LetterCard, ProfessorCard, makeDraft, type LetterDraft, type ProfessorDraft, type Recipient, type Tone } from "@/components/saida/LetterMode";
import { DemoReplay } from "@/components/saida/DemoReplay";
import { AckBlock, SubmissionBadge, type BoardActions } from "@/components/team/StationDetail";
import { Meta, StatusBadge } from "@/components/ui";
import { looseCount, regroup, regroupText, revertRun } from "@/components/team/OrganizeTools";
import { useDemoScene } from "@/lib/client/demo-scene";
import { DEMO_LETTER, DEMO_REPLAY, DEMO_REVIEW_ITEMS, DEMO_SUMMARY, LAST_SCENE } from "@/lib/demo/scenario";
import type { Board, Clarification } from "@/lib/model/board";
import { ErrorCard, LoadingCard, NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { rememberSince, useBoard, useMine, useSource, useToday } from "@/lib/client/source";
import { boardIsEmpty, weekTodo } from "@/lib/model/board";
import { briefLine, myOpenTasks, weekReply, type MyNudge } from "@/lib/saida/brief";
import { formatDateTime } from "@/lib/format";

export function SaidaScreen() {
  return (
    <Suspense fallback={<LoadingCard />}>
      <SaidaScreenInner />
    </Suspense>
  );
}

function SaidaScreenInner() {
  const [fresh, setFresh] = useState<string | null>(null); // 방금 정리한 업로드(오른쪽 현황에서 바뀐 칸 강조)
  const mine = useMine();
  const today = useToday();
  const { board, failed, reload } = useBoard(mine.state === "ready" && mine.teamId ? mine.teamId : null);

  if (mine.state === "loading") return <LoadingCard />;
  if (mine.state === "error") return <ErrorCard onRetry={mine.reload} />;
  if (mine.state === "signed-out") return <SignInCard next="/home" />;
  if (!mine.team) return <NoTeamCard />;
  if (failed) return <ErrorCard onRetry={reload} />;

  return (
    <>
      <h1 className="sr-only">사이다</h1>
      {mine.teams.length > 1 && <TeamPicker teams={mine.teams} teamId={mine.teamId} onChange={mine.setTeamId} />}
      <div className="saida-layout">
        <section className="saida-pane" aria-label="사이다와 대화">
          {board && today && mine.me ? (
            <Talk key={board.teamId} board={board} today={today} myId={mine.me.id} nudges={mine.nudges} kakaoOff={!!mine.me && mine.me.kakao.connected && !mine.me.kakao.talkMessageConsented}
              iConsented={mine.team.iConsented} onTeamChanged={mine.reload} onBoardChanged={reload} onUploadDone={setFresh} />
          ) : <LoadingCard />}
        </section>
        <aside className="board-pane" aria-label="팀 현황">
          {board && today ? <TeamPanel board={board} today={today} figure={false} compact highlightUpload={fresh} onChanged={reload} /> : <LoadingCard />}
        </aside>
      </div>
    </>
  );
}

// 편지 모드 항목: 이 화면의 상태에만 있고 대화 기록(sessionStorage)에 저장하지 않는다(원문 보호, 설계 §7.3)
type LetterItem = { id: string; kind: "mine" | "note" | "card" | "prof"; text?: string; draft?: LetterDraft; prof?: ProfessorDraft; error?: boolean };

type Answer = {
  answer: string;
  proposals: { type: string; id: string; summary: string }[];
  needsConfirmation: boolean;
  evidence: { messages: { id: string; at: string; sender: string; text: string }[]; tasks: { id: string; title: string; due: string | null; status: string }[] };
  toolsUsed: { name: string; ok: boolean }[];
  applied?: { entity: string; id: string; summary: string; status?: string }[];
};
type Item = {
  id: string; role: "user" | "saida"; text: string; answer?: Answer; rows?: { id: string; label: string; title: string; due: string | null }[]; error?: boolean;
  upload?: string;                         // 정리를 마친 업로드(파일 되돌리기 버튼)
  undo?: { entity: string; id: string };   // 말로 바꾼 내 업무(되돌리기 버튼)
  run?: string;                            // [주제 다시 묶기] 실행(한 번에 되돌리기 버튼)
  done?: boolean;                          // 되돌리기를 이미 누름
};

const MAX_LEN = 1000;
const NUDGE_LABEL: Record<string, string> = { opinion_request: "의견 요청", deadline_reminder: "리마인드", self_reminder: "나에게 리마인드", assignment: "맡은 일", decision_changed: "바뀐 결정", status_check: "상태 확인 요청" };
const MAX_KEPT = 40;
const PROPOSAL_LINK: Record<string, string> = { letter_draft: "/letters/new?draft=", task_change: "/home?review=1", reminder: "/letters" };

// 대화 기록은 같은 탭 안에서만 유지한다(sessionStorage, 서버에 원문 저장 안 함). 저장이 안 되는 환경이면 이번 화면에서만.
function readKept(key: string): Item[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v.slice(-MAX_KEPT) : [];
  } catch {
    return [];
  }
}
function keep(key: string, items: Item[]) {
  try {
    sessionStorage.setItem(key, JSON.stringify(items.slice(-MAX_KEPT)));
  } catch {
    // 저장할 수 없으면 이번 화면에서만 기억한다
  }
}

type BriefData = { firstVisit: boolean; lastSeenAt: string | null; changed: number; myDueToday: number };

// 글자가 하나씩 나타나는 말풍선(사이다 입 움직임과 같은 55ms). 스크린리더에는 전체 글을 한 번에 준다.
// /demo 발표 모드(?present=1)에서는 한 글자씩 치지 않고 바로 보여 준다(P12).
function TypedText({ text }: { text: string }) {
  const [n, setN] = useState(0);
  const instant = !!useDemoScene()?.present;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 글이 바뀌면 처음부터 다시 씀
    setN(0);
    if (instant || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce") { setN(text.length); return; }
    const id = window.setInterval(() => setN((v) => (v >= text.length ? v : v + 1)), 55);
    return () => window.clearInterval(id);
  }, [text, instant]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="typed">{text.slice(0, n)}<span className="typed-rest">{text.slice(n)}</span></span>
    </>
  );
}

function useSoundToggle() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    armSound();
    const sync = () => setOn(soundOn());
    sync();
    window.addEventListener("saida-sound", sync);
    return () => window.removeEventListener("saida-sound", sync);
  }, []);
  return [on, () => setSoundOn(!on)] as const;
}

export function Talk({ board, today, myId, nudges, kakaoOff, iConsented, onTeamChanged, onBoardChanged, onUploadDone, compact = false }: {
  board: NonNullable<ReturnType<typeof useBoard>["board"]>;
  today: string;
  myId: string;
  nudges: ReturnType<typeof useMine>["nudges"];
  kakaoOff: boolean;
  iConsented: boolean;
  onTeamChanged: () => Promise<void>;
  onBoardChanged: () => Promise<void>;
  onUploadDone?: (uploadId: string) => void;
  compact?: boolean; // 아래에서 올라오는 대화 시트(따라다니는 작은 사이다가 이미 있으므로 큰 사이다를 그리지 않음)
}) {
  const { demo, base } = useSource();
  const scene = useDemoScene(); // /demo 시연 재생 중이면 장면 상태(정식 화면에서는 null)
  const params = useSearchParams();
  const key = `saida.chat.${board.teamId}`;
  const [items, setItems] = useState<Item[]>([]);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [giving, setGiving] = useState(false);
  const [ready, setReady] = useState(false);
  const [brief, setBrief] = useState<BriefData | null>(null);
  const [nowMs, setNowMs] = useState(0);
  const [first, setFirst] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [sound, toggleSound] = useSoundToggle();
  const [file, setFile] = useState<{ f: File; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [giveFailed, setGiveFailed] = useState(false);
  const [lastUpload, setLastUpload] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const [letterOn, setLetterOn] = useState(false);
  const [letterTo, setLetterTo] = useState<Recipient>(null);
  const [letterTone, setLetterTone] = useState<Tone>("soft");
  const [letterAnon, setLetterAnon] = useState(true);
  const [letterItems, setLetterItems] = useState<LetterItem[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const seq = useRef(0);
  const logRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 같은 탭에서 나눈 대화를 다시 보여 줌(브라우저 저장소는 화면이 뜬 뒤에만 읽음)
    setItems(readKept(key));
    if (params.get("give") === "1") setGiving(true);
    if (params.get("review") === "1") window.setTimeout(() => document.getElementById("review")?.scrollIntoView({ block: "center" }), 600);
    // 저장된 대화를 읽은 다음부터 크기 변화를 움직임으로 보여 준다(처음 그릴 때 튀지 않게)
    requestAnimationFrame(() => setReady(true));
  }, [key, params]);

  useEffect(() => {
    logRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [items.length, pending, letterItems.length]);

  // 축하(설계 §3.6): 업무가 해결되거나 편지가 전달되면 기포가 터진다(효과음은 켜 둔 경우만)
  const cheer = useCallback((sound: "done" | "send") => {
    play(sound);
    setCelebrate(true);
    window.setTimeout(() => setCelebrate(false), 1000);
  }, []);

  const mine = useMemo(() => myOpenTasks(board.tasks, myId), [board.tasks, myId]);
  const bubble = briefLine(mine, nudges, today);

  // 들어올 때 브리핑(설계 §4.2): 내 마지막 방문 이후 바뀐 것·오늘 마감. 읽은 뒤 이번 방문을 기록한다(본인 것만).
  const briefFor = useRef<string | null>(null);
  /* eslint-disable react-hooks/set-state-in-effect -- 화면이 뜬 뒤에만 현재 시각·브라우저 저장소·브리핑을 읽음 */
  useEffect(() => {
    if (compact || briefFor.current === board.teamId) return; // 팀마다 들어올 때 한 번만(현황을 다시 불러와도 다시 세지 않음)
    briefFor.current = board.teamId;
    setNowMs(demo ? new Date(`${DEMO_TODAY}T05:00:00Z`).getTime() : Date.now());
    if (demo) {
      setBrief({ firstVisit: false, lastSeenAt: `${DEMO_TODAY}T00:00:00+09:00`, changed: 3, myDueToday: mine.filter((t) => t.due === today).length });
    } else {
      api<BriefData>(`/api/teams/${board.teamId}/brief`).then(async (r) => {
        if (r.body.data) {
          setBrief(r.body.data);
          // 바뀐 곳 강조 기준(브리핑과 같은 '지난번 방문')을 이 탭에 기억하고 팀 현황을 그 기준으로 다시 불러온다
          rememberSince(board.teamId, r.body.data.lastSeenAt);
        }
        await api(`/api/teams/${board.teamId}/brief`, { method: "POST" });
        if (r.body.data?.lastSeenAt) await onBoardChanged();
      });
    }
    // 첫 만남 '퐁'은 이 기기에서 한 번만
    try {
      if (localStorage.getItem("saida.met") !== "1") { setFirst(true); localStorage.setItem("saida.met", "1"); }
    } catch { /* 저장할 수 없으면 생략 */ }
  }, [board.teamId, compact, demo, mine, today, onBoardChanged]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const briefText = !brief ? bubble
    : brief.firstVisit || first ? "처음 만나서 반가워요! 대화 파일을 건네주면 팀 상황을 정리해 둘게요."
    : brief.changed || brief.myDueToday ? `지난번 이후 바뀐 것 ${brief.changed}개, 오늘 마감 ${brief.myDueToday}개예요.`
    : "안녕하세요! 무엇을 도와드릴까요?";
  const mood = nowMs ? moodFor({ now: new Date(nowMs), myDueToday: brief?.myDueToday ?? 0, teamTasks: board.tasks.length, teamOpenTasks: board.tasks.filter((t) => t.status !== "done").length, lastSeenAt: brief?.lastSeenAt ?? null }) : "calm";
  const todo = weekTodo(board.tasks, today);
  const checks = board.clarifications.filter((c) => c.status === "open").length;

  function push(...add: Omit<Item, "id">[]) {
    setItems((prev) => {
      const next = [...prev, ...add.map((a) => ({ ...a, id: `${Date.now()}-${seq.current++}` }))];
      keep(key, next);
      return next;
    });
  }

  function askWeek() {
    const r = weekReply(mine, today);
    push({ role: "user", text: "이번 주 내 할 일" }, { role: "saida", text: r.text, rows: r.rows });
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const q = text.trim();
    if (!q || pending) return;
    if (letterOn) return sendLetterText(q);
    setText("");
    push({ role: "user", text: q });
    if (demo) {
      push({ role: "saida", text: "(예시 답변) 예시 화면에서는 AI를 부르지 않아요. 실제 화면에서는 팀 기록을 확인해 근거와 함께 답해요." });
      return;
    }
    setPending(true);
    const res = await fetch("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ teamId: board.teamId, message: q }) }).catch(() => null);
    const body = res ? ((await res.json().catch(() => null)) as { status: string; data: Answer | null; message: string } | null) : null;
    push(body?.status === "ok" && body.data
      ? { role: "saida", text: body.data.answer, answer: body.data, undo: body.data.applied?.[0] ? { entity: body.data.applied[0].entity, id: body.data.applied[0].id } : undefined }
      : { role: "saida", text: `답하지 못했어요. ${body?.message ?? "서버에 연결하지 못했어요."}`, error: true });
    setPending(false);
    if (body?.data?.applied?.length) {
      if (body.data.applied.some((a) => a.status === "done")) cheer("done");
      await onBoardChanged();
    }
  }

  // ── 편지 모드(설계 §7) ──
  const addLetter = (...add: Omit<LetterItem, "id">[]) => setLetterItems((prev) => [...prev, ...add.map((a) => ({ ...a, id: `L${Date.now()}-${seq.current++}` }))]);
  function enterLetter() {
    setLetterOn(true);
    setLetterItems([]);
    if (demo) setText(DEMO_LETTER_TEXT);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  }
  function exitLetter() {
    // 나가면 원문과 순화안 카드를 화면에서도 지운다(초안은 서버의 '보낸 편지'에 나만 보이게 남음)
    setLetterOn(false);
    setLetterItems([]);
    setLetterTo(null);
    setText("");
  }
  async function sendLetterText(q: string) {
    if (!letterTo) { addLetter({ kind: "note", text: "누구에게 전할지 먼저 골라 주세요." }); return; }
    setText("");
    addLetter({ kind: "mine", text: q });
    setPending(true);
    const r = await makeDraft({ demo, teamId: board.teamId, text: q, recipient: letterTo, anonymous: letterAnon, tone: letterTone, members: board.members });
    setPending(false);
    if (r.prof) addLetter({ kind: "prof", prof: r.prof });
    else if (r.draft) addLetter(...(demo ? [{ kind: "note" as const, text: "(예시) 예시 화면은 AI를 부르지 않아요. 저장해 둔 예시 문장의 결과를 보여 줘요." }] : []), { kind: "card", draft: r.draft });
    else addLetter({ kind: "note", text: `다듬지 못했어요. ${r.error ?? ""} 예시를 대신 보여 주지 않아요.`, error: true });
  }
  function letterSent(d: LetterDraft) {
    cheer("send");
    exitLetter();
    push({ role: "saida", text: `사이다가 전했어요. ${d.toTeam ? "팀 전체" : d.recipientNickname ?? "받는 사람"} 편지함에 '사이다' 이름으로 도착했어요.${demo ? " (예시)" : ""}` });
    if (scene) { sceneSent.current = true; if (scene.scene < LAST_SCENE) scene.goto(LAST_SCENE); }
  }

  // ── /demo 시연 재생(설계 §8.1): 장면이 바뀌면 그 장면에 맞게 대화를 채운다(AI·서버 호출 없음) ──
  const sceneSent = useRef(false);
  const sceneSeen = useRef({ reset: -1, scene: -1 });
  const demoSummary = useCallback(() => {
    setItems((prev) => {
      if (prev.some((i) => i.upload === DEMO_SUMMARY.uploadId)) return prev;
      const next = [...prev, { id: `${Date.now()}-g`, role: "saida" as const, text: `주제 ${DEMO_SUMMARY.topics}개를 정리했어요. 반영 대기 ${DEMO_SUMMARY.pending}개를 확인해 주세요. 주제와 논의 흐름만 바로 정리했고, 업무·변경은 승인한 뒤에 팀 현황에 들어가요. (예시)`, upload: DEMO_SUMMARY.uploadId }];
      keep(key, next);
      return next;
    });
  }, [key]);
  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps -- 시연 장면이 바뀔 때만 대화를 채움 */
  useEffect(() => {
    if (!scene || compact) return;
    const seen = sceneSeen.current;
    if (seen.reset !== scene.resetCount) {
      // [처음부터 다시]·?scene=N: 대화를 비우고 그 장면부터
      if (seen.reset !== -1 || scene.resetCount > 0) { setItems([]); keep(key, []); exitLetter(); setGiving(false); sceneSent.current = false; }
      seen.reset = scene.resetCount;
    }
    if (seen.scene === scene.scene) return;
    seen.scene = scene.scene;
    const n = scene.scene;
    if (n === 1) setGiving(true);
    if (n >= 2) { demoSummary(); setGiving(false); }
    if (n === 6 && !letterOn) {
      setLetterOn(true);
      setLetterTo({ type: "member", memberId: "m3" });
      setLetterItems([{ id: "L-demo-1", kind: "mine", text: DEMO_LETTER_TEXT }, { id: "L-demo-2", kind: "note", text: "(예시) 저장해 둔 순화 결과예요. 받는 사람·익명을 확인하고 [보내기]를 눌러 보세요." }, { id: "L-demo-3", kind: "card", draft: { ...DEMO_LETTER } }]);
    }
    if (n === LAST_SCENE && !sceneSent.current) letterSent(DEMO_LETTER);
  }, [scene?.scene, scene?.resetCount]);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
  // 바뀐 결정 개인 요청 카드의 [확인했어요](정식 화면): 본인 것만 저장, 팀에는 개수만
  const realAck: BoardActions = {
    demo: false,
    edit: async () => null, revert: async () => null, changeDecision: async () => null,
    ack: async (id, on) => {
      const r = await api(`/api/decisions/${id}/ack`, { method: on ? "POST" : "DELETE" });
      if (r.http === 200) { await onBoardChanged(); return null; }
      return r.body.message;
    },
  };
  const demoActions: BoardActions | null = scene ? {
    demo: true,
    edit: async () => "예시 화면에서는 저장하지 않아요.",
    revert: async () => "예시 화면에서는 저장하지 않아요.",
    changeDecision: async () => "예시 화면에서는 저장하지 않아요.",
    ack: async (id, on) => { scene.ack(id, on); if (on && scene.scene === 5) window.setTimeout(() => scene.goto(6), 1200); return null; },
  } : null;

  // 대화가 비면 사이다가 무대 가운데에 크게, 대화가 시작되면 위쪽 작은 아바타로(설계 §4.1)
  const started = items.length > 0 || letterOn;
  const heroText = pending ? "기록을 확인하고 있어요…" : briefText;
  const lastSaida = [...items].reverse().find((i) => i.role === "saida");
  const speaking = pending ? "" : lastSaida ? lastSaida.text : heroText;
  const hasChanges = !!brief && !brief.firstVisit && (brief.changed > 0 || brief.myDueToday > 0);

  // 파일 건네기(설계 §5): 끌어놓기·첨부하면 바로 읽고 정리한다
  const [demoFile, setDemoFile] = useState(DEMO_REPLAY.file);
  const demoGive = (name?: string) => {
    setGiving(true);
    if (!scene) return;
    if (name) setDemoFile(name);
    if (scene.scene === 0) scene.goto(1);
  };
  const give = (f: File | undefined | null) => {
    if (demo) { demoGive(f?.name); return; } // 예시 화면: 파일을 읽지 않고 저장해 둔 결과로 재생
    if (!f) return;
    setGiving(true);
    setGiveFailed(false);
    setFile((v) => ({ f, n: (v?.n ?? 0) + 1 }));
  };
  const onDone = useCallback((r: GiveResult) => {
    const s = r.summary;
    const text = s.pending === 0 && s.topics === 0 ? "새로 정리할 내용이 없었어요."
      : `주제 ${s.topics}개를 정리했어요. ${s.pending ? `반영 대기 ${s.pending}개를 확인해 주세요.` : "반영할 후보는 없어요."}${s.checks ? ` 확인 필요 ${s.checks}개도 있어요.` : ""}`;
    setItems((prev) => { const next = [...prev, { id: `${Date.now()}-g`, role: "saida" as const, text, upload: r.uploadId }]; keep(key, next); return next; });
    setLastUpload(r.uploadId);
    onUploadDone?.(r.uploadId);
    cheer("done");
  }, [key, onUploadDone, cheer]);
  async function revertUpload(item: Item) {
    if (!item.upload || item.done) return;
    const r = await api<{ reverted: number; skipped: number; note: string }>(`/api/uploads/${item.upload}/revert`, { method: "POST" });
    setItems((prev) => { const next = prev.map((x) => (x.id === item.id ? { ...x, done: true } : x)); keep(key, next); return next; });
    push({ role: "saida", text: r.body.data ? `${r.body.data.reverted}개를 되돌렸어요. ${r.body.data.note}` : r.body.message, error: !r.body.data });
    await onBoardChanged();
  }
  // [주제 다시 묶기](A55): 주제 없이 정리된 항목이 많으면 대화에서도 바로
  const [regrouping, setRegrouping] = useState(false);
  async function doRegroup() {
    if (demo || regrouping) return;
    setRegrouping(true);
    push({ role: "user", text: "주제 다시 묶어 줘" });
    const r = await regroup(board.teamId);
    setRegrouping(false);
    push(r.ok ? { role: "saida", text: regroupText(r.r), run: r.r.runId } : { role: "saida", text: `다시 묶지 못했어요. ${r.message}`, error: true });
    if (r.ok) await onBoardChanged();
  }
  async function undoRun(item: Item) {
    if (!item.run || item.done) return;
    const t = await revertRun(board.teamId, item.run);
    setItems((prev) => { const next = prev.map((x) => (x.id === item.id ? { ...x, done: true } : x)); keep(key, next); return next; });
    push({ role: "saida", text: t });
    await onBoardChanged();
  }
  const loose = looseCount(board);

  async function undo(item: Item) {
    if (!item.undo || item.done) return;
    const r = await api(`/api/teams/${board.teamId}/revert`, json("POST", item.undo));
    setItems((prev) => { const next = prev.map((x) => (x.id === item.id ? { ...x, done: true } : x)); keep(key, next); return next; });
    push({ role: "saida", text: r.http === 200 ? "되돌렸어요." : r.body.message, error: r.http !== 200 });
    await onBoardChanged();
  }
  // 이번에 정리한 파일의 '확인 필요'는 대화에서 묻는다(업로드당 5개까지, 서버가 정함)
  // 대화에 남아 있는 정리 결과(같은 탭)의 업로드들 — 새로 고침해도 질문이 다시 보인다
  const askedUploads = new Set([...items.filter((i) => i.upload && !i.done).map((i) => i.upload!), ...(lastUpload ? [lastUpload] : [])]);
  const questions = board.clarifications.filter((c) => c.uploadId && askedUploads.has(c.uploadId) && c.askInChat && c.status === "open" && (!scene || scene.scene >= 3));

  // 파일을 끌어오면 사이다가 반긴다. 놓으면 건네기 칸을 연다
  const drag = {
    onDragEnter: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragging(false); give(e.dataTransfer.files?.[0]); },
  };

  return (
    <div className={`talk ${ready ? "is-ready" : ""} ${dragging ? "is-dragging" : ""} ${compact ? "is-compact" : ""}`} {...drag}>
      {!compact && (
        <div className={`talk-hero ${started && !busy && scene?.scene !== 1 ? "is-avatar" : "is-stage"} ${first ? "is-first" : ""}`}>
          <div className={`hero-figure ${celebrate ? "celebrate" : ""}`}>
            <LiveSaida size={200} base={giveFailed ? "fail" : boardIsEmpty(board) ? "empty" : "idle"} mood={mood} analyzing={busy || scene?.scene === 1} pose={pending ? "thinking" : undefined} dragging={dragging} speaking={speaking} label="사이다" />
          </div>
          <p className="bubble" role="status"><TypedText text={dragging ? "여기에 놓아 주세요!" : busy || scene?.scene === 1 ? "대화를 읽고 정리하고 있어요…" : scene?.scene === 0 ? "예시 대화 파일을 저에게 끌어다 놓거나 [대화 파일 건네기]를 눌러 보세요!" : giveFailed ? "정리하지 못한 부분이 있어요. 아래에서 다시 시도할 수 있어요." : heroText} /></p>
          {hasChanges && !started && (
            <div className="brief-links">
              {brief.changed > 0 && <Link className="chip chip-sm" href={`${base}/team`}>바뀐 것 보기</Link>}
              {brief.myDueToday > 0 && <button type="button" className="chip chip-sm" onClick={askWeek}>오늘 마감 보기</button>}
            </div>
          )}
          <button type="button" className="sound-btn" aria-pressed={sound} onClick={() => { toggleSound(); if (!sound) window.setTimeout(() => play("tap"), 30); }}>
            {sound ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}<span className="sr-only">효과음 {sound ? "끄기" : "켜기"}</span>
          </button>
        </div>
      )}

      <div className="quick" role="group" aria-label="빠른 요청">
        <button type="button" className="chip chip-lg" aria-expanded={giving} onClick={() => (scene && scene.scene === 0 ? demoGive() : setGiving((v) => !v))}><FileUp aria-hidden="true" className="chip-icon" />대화 파일 건네기</button>
        <input ref={picker} type="file" accept=".csv,.txt,.md" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { give(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className={`chip chip-lg ${letterOn ? "is-on" : ""}`} aria-pressed={letterOn} onClick={() => (letterOn ? exitLetter() : enterLetter())}><HeartHandshake aria-hidden="true" className="chip-icon" />하기 어려운 말 전하기</button>
        <button type="button" className="chip chip-lg" onClick={askWeek}><CalendarCheck aria-hidden="true" className="chip-icon" />이번 주 내 할 일</button>
      </div>

      {/* 휴대폰: 팀 현황 대신 요약 카드 */}
      <Link className="board-summary" href={`${base}/team`}>
        <span className="board-summary-text"><strong>팀 현황</strong><span>이번 주 할 일 <b className="num">{todo.length}</b>개</span>{checks > 0 && <span>확인 필요 <b className="num">{checks}</b>개</span>}{(board.pending ?? 0) > 0 && <span>반영 대기 <b className="num">{board.pending}</b>개</span>}</span>
        <span className="link">팀 현황 보기</span>
      </Link>

      {giving && (
        <div className="give">
          {demo ? (
            scene?.scene === 1 ? <DemoReplay fileName={demoFile} onDone={() => { scene.goto(2); cheer("done"); }} />
            : scene?.scene === 0 ? (
              <div className="give-drop">
                <p><strong>예시 파일을 사이다에게 끌어다 놓거나 아래 버튼을 눌러 주세요.</strong></p>
                <p className="small muted">예시 화면은 파일을 읽거나 저장하지 않고, 저장해 둔 정리 결과로 재생해요(AI를 부르지 않아요).</p>
                <div className="btn-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => demoGive()}>예시 파일 건네기</button>
                  <a className="btn btn-ghost btn-sm" href="/demo/sample-team-chat.csv" download>예시 파일 내려받기</a>
                </div>
              </div>
            ) : <p className="chat-msg chat-saida">(예시) 주제와 논의 흐름만 오른쪽 팀 현황에 바로 정리했어요. 새 업무·변경은 반영 대기에서 확인한 뒤에 들어가요.</p>
          ) : file ? (
            <GiveFlow key={file.n} teamId={board.teamId} file={file.f} members={board.members} iConsented={iConsented} onBusy={setBusy} onFailed={setGiveFailed}
              onDone={onDone} onBoardChanged={onBoardChanged} onTeamChanged={onTeamChanged} />
          ) : (
            <div className="give-drop">
              <p><strong>사이다에게 파일을 끌어다 놓거나 골라 주세요.</strong></p>
              <p className="small muted">카톡 Mac에서 내보낸 CSV, 회의록·문서(TXT·MD). 휴대폰·윈도우 카톡 TXT는 준비 중이에요. 전화번호·이메일·계좌번호는 가려서 저장해요.</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => picker.current?.click()}>파일 고르기</button>
            </div>
          )}
        </div>
      )}

      <ol className="chat-log" ref={logRef} aria-live="polite">
        {kakaoOff && (
          <li className="chat-msg chat-saida">
            <span className="sr-only">사이다:</span>
            <p>카톡 알림을 받지 않고 있어서 리마인드는 이 화면과 편지함으로만 와요. <Link className="link" href={`${base}/settings`}>알림 설정</Link></p>
          </li>
        )}
        {nudges.filter((n) => !scene || n.kind !== "decision_changed" || scene.scene >= 5).slice(0, 3).map((n) => {
          const ackId = n.kind === "decision_changed" ? (n.linkPath?.match(/station=d:([\w-]+)/)?.[1] ?? null) : null;
          const ack = ackId ? board.acks?.[ackId] : undefined;
          const Icon = n.kind === "opinion_request" ? MessageCircleQuestion : n.kind === "decision_changed" ? Repeat : Bell;
          return (
            <li key={n.id} className="chat-card">
              <span className="sr-only">사이다:</span>
              <span className="chat-card-icon" aria-hidden="true"><Icon /></span>
              <div className="chat-card-body">
                <p className="chat-card-title">{n.topic}</p>
                {n.body && <p className="chat-card-line">{n.body}</p>}
                {n.kind === "decision_changed" && <p className="chat-card-line"><Link className="link" href={`${base}/team${n.linkPath?.startsWith("/team?") ? n.linkPath.slice(5) : ""}`}>팀 현황에서 확인하기</Link></p>}
                {ackId && ack && (demoActions || !demo) && <AckBlock ack={ack} decisionId={ackId} actions={demoActions ?? realAck} />}
                {n.askDone && !demo && <AskDone n={n} onDone={async () => { cheer("done"); await onBoardChanged(); await onTeamChanged(); }} />}
                <p className="chat-card-meta">
                  <span>{NUDGE_LABEL[n.kind] ?? "리마인드"}</span>
                  <span className="pill-mine">나만 보기</span>
                  <time className="num">{formatDateTime(n.createdAt)}</time>
                </p>
              </div>
            </li>
          );
        })}
        {items.map((m) => (
          <li key={m.id} className={`chat-msg chat-${m.role}`}>
            <span className="sr-only">{m.role === "saida" ? "사이다:" : "나:"}</span>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
            {m.rows && m.rows.length > 0 && (
              <ul className="chat-rows">
                {m.rows.map((r) => <li key={r.id}><span className="dday">{r.label}</span><span>{r.title}</span>{r.due ? <span className="muted small num">{r.due}</span> : null}</li>)}
              </ul>
            )}
            {m.answer && <AnswerExtra a={m.answer} base={base} />}
            {m.upload && !demo && <button type="button" className="chip chip-sm chat-action" disabled={m.done} onClick={() => revertUpload(m)}>{m.done ? "되돌렸어요" : "이 파일 정리 되돌리기"}</button>}
            {m.undo && !demo && <button type="button" className="chip chip-sm chat-action" disabled={m.done} onClick={() => undo(m)}>{m.done ? "되돌렸어요" : "되돌리기"}</button>}
            {m.run && !demo && <button type="button" className="chip chip-sm chat-action" disabled={m.done} onClick={() => undoRun(m)}>{m.done ? "되돌렸어요" : "이번 다시 묶기 되돌리기"}</button>}
          </li>
        ))}
        {scene?.scene === 2 && <li className="chat-msg chat-saida"><button type="button" className="chip chip-sm" onClick={() => scene.goto(3)}>반영 대기 {DEMO_SUMMARY.pending}개 비교·승인하기</button></li>}
        {!demo && loose >= 3 && !items.some((i) => i.run && !i.done) && (
          <li className="chat-card">
            <span className="sr-only">사이다:</span>
            <span className="chat-card-icon" aria-hidden="true"><Shuffle /></span>
            <div className="chat-card-body">
              <p className="chat-card-title">주제 없이 정리된 항목이 {loose}개예요</p>
              <p className="chat-card-line">주제별로 다시 묶어 노선도에서 보기 쉽게 할까요? 사람이 고친 항목은 그대로 두고, 한 번에 되돌릴 수 있어요.</p>
              <button type="button" className="chip chip-sm chat-action" disabled={regrouping} onClick={doRegroup}>{regrouping ? "묶는 중…" : "주제 다시 묶기"}</button>
            </div>
          </li>
        )}
        {!demo && <ReviewCards teamId={board.teamId} members={board.members} refreshKey={board} onChanged={onBoardChanged}
          onSaid={(text, error) => { if (error) push({ role: "saida", text, error: true }); else if (/반영했어요/.test(text)) cheer("done"); }} />}
        {scene?.scene === 3 && (() => {
          const pendingDemo = DEMO_REVIEW_ITEMS.filter((x) => !scene.reviews[x.id]);
          if (pendingDemo.length === 0) {
            return <li className="chat-msg chat-saida"><button type="button" className="chip chip-sm" onClick={() => scene.goto(4)}>결과물 제출 보러 가기</button></li>;
          }
          return (
            <ReviewCards teamId={board.teamId} members={board.members} refreshKey={scene.reviews} onChanged={onBoardChanged}
              onSaid={() => {}}
              demo={{
                extractions: pendingDemo as Ex[],
                proposals: [],
                onDecide: (_kind, id, body) => {
                  const decision = body.decision === "reject" ? "reject" : "approve";
                  const target = body.target as { mode?: "new" | "merge"; fields?: string[] } | undefined;
                  const edited = body.edited as { title?: string; assigneeUserId?: string | null; due?: string | null; requirements?: string | null } | undefined;
                  scene.decideReview(id, { action: decision, mode: target?.mode, fields: target?.fields, edited });
                  if (decision === "approve") {
                    cheer("done");
                    push({ role: "saida", text: target?.mode === "merge" ? "기존 업무에 고른 칸만 반영했어요. (예시)" : "새 업무로 팀 현황에 반영했어요. (예시)" });
                  } else {
                    push({ role: "saida", text: "이 후보는 반영하지 않았어요. (예시)" });
                  }
                  if (pendingDemo.length <= 1) window.setTimeout(() => scene.goto(4), 900);
                },
                onApproveQuick: () => {
                  const remaining = pendingDemo.filter((x) => !x.quick).length;
                  scene.approveAllQuick();
                  cheer("done");
                  push({ role: "saida", text: "겹침·빈칸 없는 후보를 한 번에 반영했어요. (예시)" });
                  if (remaining === 0) window.setTimeout(() => scene.goto(4), 900);
                },
              }} />
          );
        })()}
        {scene?.scene === 4 && (
          <li className="chat-card" data-demo-focus="submit">
            <span className="sr-only">사이다:</span>
            <span className="chat-card-icon" aria-hidden="true"><FileCheck2 /></span>
            <div className="chat-card-body">
              <p className="chat-card-title">결과물 제출과 정시·지각 배지</p>
              <p className="chat-card-line"><strong>설문조사 문항 초안 작성</strong> <StatusBadge status={scene.markedDone ? "done" : "in_progress"} /> <SubmissionBadge state={scene.submitted ? "submitted" : "not_submitted"} /></p>
              <p className="small muted">수행 조건: 구글 폼 10문항 이내, 팀원 검토 의견 반영</p>
              <p className="chat-card-line"><strong>경쟁 서비스 조사 정리</strong> <StatusBadge status="in_progress" /> <SubmissionBadge state="late_submitted" /></p>
              <p className="small muted"><Meta items={["지각 18분 늦음", "마감일 23:59(한국 시간) 기준"]} /></p>
              {!scene.submitted ? (
                <div className="btn-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => { scene.submitDemo(); cheer("done"); }}>예시 결과물 링크 제출하기</button>
                </div>
              ) : (
                <>
                  <p className="small muted">제출 링크: https://docs.example.com/saida-survey-v2 (정시)</p>
                  {!scene.markedDone ? (
                    <>
                      <p className="chat-card-line">링크를 냈어요. 진행 상태는 아직 &lsquo;진행 중&rsquo;이에요. 끝남으로 바꿀까요?</p>
                      <div className="btn-row">
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => { scene.markDemoDone(); cheer("done"); window.setTimeout(() => scene.goto(5), 900); }}>끝남으로 바꾸기</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.setTimeout(() => scene.goto(5), 400)}>아직이에요</button>
                      </div>
                    </>
                  ) : (
                    <div className="btn-row">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => scene.goto(5)}>바뀐 결정 확인하러 가기</button>
                    </div>
                  )}
                </>
              )}
            </div>
          </li>
        )}
        {scene?.scene === 4 && (() => {
          // 장면 4 끝(P12): 사이다에게 묻고 저장해 둔 예시 데이터로 답한다(AI를 부르지 않음). 답은 지금 예시 팀 현황에서 계산
          const left = scene.board.tasks.filter((t) => t.assignee?.userId === myId && t.status !== "done" && (t.submission?.state === "not_submitted" || t.submission?.state === "overdue"));
          return (
            <>
              <li className="chat-msg chat-user"><span className="sr-only">나:</span><p>내가 제출 안 한 결과물은?</p></li>
              <li className="chat-msg chat-saida" data-demo-focus="ask">
                <span className="sr-only">사이다:</span>
                <p>{left.length ? `아직 내지 않은 결과물이 ${left.length}개 있어요.` : "내가 맡은 일 중 아직 내지 않은 결과물은 없어요."}</p>
                {left.length > 0 && <ul className="chat-rows">{left.map((t) => <li key={t.id}><span className="dday">{t.submission?.state === "overdue" ? "마감 지남" : "미제출"}</span><span>{t.title}</span>{t.due ? <span className="muted small num">{t.due}</span> : null}</li>)}</ul>}
                <p className="small muted">(예시) 제출 상태는 진행 상태와 따로예요. AI를 부르지 않고 예시 데이터로 답했어요.</p>
              </li>
            </>
          );
        })()}
        {!demo && questions.map((q) => <QuestionCard key={q.id} q={q} board={board} onAnswered={async (done) => { if (done) cheer("done"); await onBoardChanged(); }} />)}
        {letterItems.map((m) => m.kind === "card" && m.draft ? (
          <LetterCard key={m.id} draft={m.draft} members={board.members} demo={demo} tone={letterTone}
            onChange={(d) => setLetterItems((prev) => prev.map((x) => (x.id === m.id ? { ...x, draft: d } : x)))}
            onSent={letterSent} onHeld={() => { exitLetter(); push({ role: "saida", text: "보내지 않았어요. 누구에게도 전달되지 않았어요." }); }} />
        ) : m.kind === "prof" && m.prof ? (
          <ProfessorCard key={m.id} draft={m.prof} teamId={board.teamId} tone={letterTone}
            onChange={(d) => setLetterItems((prev) => prev.map((x) => (x.id === m.id ? { ...x, prof: d } : x)))}
            onClose={() => { exitLetter(); push({ role: "saida", text: "교수님께 보낼 글을 닫았어요. 원문과 다듬은 글은 남기지 않았어요." }); }} />
        ) : (
          <li key={m.id} className={`chat-msg ${m.kind === "mine" ? "chat-user is-letter" : "chat-saida"}`}>
            <span className="sr-only">{m.kind === "mine" ? "나(편지 원문, 나만 보기):" : "사이다:"}</span>
            <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
          </li>
        ))}
        {scene?.scene === LAST_SCENE && (
          <li className="chat-card demo-end">
            <span className="sr-only">사이다:</span>
            <div className="chat-card-body">
              <p className="chat-card-title">시연이 끝났어요{scene.elapsedSec !== null ? <span className="small muted num"> ({scene.elapsedSec}초)</span> : null}</p>
              <p className="chat-card-line">파일 건네기 → 주제·논의 흐름 정리 → 반영 대기·비교·승인 → 결과물 제출 → 결정 확인 → 편지 전달까지 AI 없이 저장해 둔 결과로 보여 드렸어요.</p>
              <div className="btn-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={scene.reset}>처음부터 다시</button>
                <Link className="btn btn-secondary btn-sm" href="/demo/team?view=people">사람별 참여 기록 보기</Link>
                <Link className="btn btn-ghost btn-sm" href="/tour">둘러보기로</Link>
              </div>
            </div>
          </li>
        )}
        {pending && <li className="chat-msg chat-saida chat-pending"><p>{letterOn ? "사이다가 말을 다듬고 있어요…" : "사이다가 기록을 확인하고 있어요…(최대 30초)"}</p></li>}
      </ol>

      <form className={`chat-form ${letterOn ? "is-letter" : ""}`} onSubmit={send}>
        {/* 편지 모드 표시·[나가기]는 입력칸 바로 위(휴대폰에서도 입력칸과 함께 떠 있어 늘 보임) */}
        {letterOn && <LetterBar members={board.members} recipient={letterTo} setRecipient={setLetterTo} anonymous={letterAnon} setAnonymous={setLetterAnon}
          tone={letterTone} setTone={setLetterTone} onExit={exitLetter} compact={letterItems.some((x) => x.kind === "card" || x.kind === "prof")} slim={scene?.scene === 6} />}
        <div className="chat-pill">
          <button type="button" className="pill-icon-btn" aria-label="대화 파일 첨부" onClick={() => (demo ? setGiving(true) : picker.current?.click())}><Paperclip aria-hidden="true" /></button>
          <label className="sr-only" htmlFor="chat-input">{letterOn ? "전하고 싶은 말(편지 원문, 나만 보기)" : "사이다에게 보낼 메시지"}</label>
          <textarea ref={inputRef} id="chat-input" rows={1} maxLength={MAX_LEN} placeholder={letterOn ? "하기 어려운 말을 편하게 털어놓아 주세요" : "예: 담당자 없는 업무 있어?"} value={text} onChange={(e) => setText(e.target.value)}
            aria-describedby="chat-help"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
          <button type="submit" className="pill-send" aria-label="보내기" disabled={pending || !text.trim()}><ArrowUp aria-hidden="true" /></button>
        </div>
        <p className="field-help chat-help" id="chat-help">{letterOn ? "편지 모드: 사이다가 다듬은 뒤 내가 [보내기]를 눌러야 전해져요. 원문은 대화 기록에 남지 않아요." : demo ? "예시 화면: 미리 준비된 답만 보여 줘요." : "질문하면 AI를 써요. 사이다는 확인하고 제안만 해요. Shift+Enter는 줄바꿈이에요."}</p>
      </form>
    </div>
  );
}

function AnswerExtra({ a, base }: { a: Answer; base: string }) {
  const n = a.evidence.tasks.length + a.evidence.messages.length;
  return (
    <>
      {n > 0 ? (
        <details className="evidence">
          <summary>근거 {n}건</summary>
          <ul>
            {a.evidence.tasks.map((t) => <li key={t.id}><p className="evidence-text">업무: {t.title}</p><p className="evidence-meta">마감 {t.due ?? "정보 없음"}</p></li>)}
            {a.evidence.messages.map((v) => <li key={v.id}><p className="evidence-text">&ldquo;{v.text}&rdquo;</p><p className="evidence-meta"><span>{v.sender}</span> <span className="num">{v.at}</span></p></li>)}
          </ul>
        </details>
      ) : <p className="chat-cite">확인된 근거가 붙지 않은 답이에요. 직접 확인해 주세요.</p>}
      {a.proposals.map((p) => (
        <p key={p.id} className="chat-cite">
          제안: {p.summary} <Link className="link" href={`${base}${PROPOSAL_LINK[p.type] ?? "/letters"}${p.type === "letter_draft" ? p.id : ""}`}>확인하러 가기</Link>
        </p>
      ))}
      {a.needsConfirmation && <p className="chat-cite">확인이 필요한 내용이 있어요. 내가 확인하기 전에는 아무것도 보내지 않아요.</p>}
    </>
  );
}

// '확인 필요' 질문 카드(설계 §5.6-3): 팀원 칩·날짜·끝났는지를 고르면 바로 반영. 파일을 올린 사람·팀장·담당자가 답할 수 있다
function QuestionCard({ q, board, onAnswered, demoAnswer }: { q: Clarification; board: Board; onAnswered: (done: boolean) => Promise<void>; demoAnswer?: (body: Record<string, unknown>) => void }) {
  const [due, setDue] = useState("");
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  const ask = q.field === "assignee" ? "누가 맡을까요?" : q.field === "due" ? "마감은 언제예요?" : "이 일은 끝났나요?";
  const why = q.reason === "conflict" ? "대화에서 서로 달라요." : q.reason === "unknown_name" ? "대화 속 이름이 팀원과 연결되지 않았어요." : q.reason === "vague_done" ? "끝났다는 말이 분명하지 않아요." : "대화에 없어요.";
  async function answer(body: Record<string, unknown>) {
    if (demoAnswer) { demoAnswer(body); return; } // 예시: 저장하지 않고 화면 상태만
    setSending(true);
    const r = await api(`/api/clarifications/${q.id}/answer`, json("POST", body));
    setSending(false);
    if (r.http === 200) await onAnswered(body.done === true);
    else setMsg(r.body.message);
  }
  return (
    <li className="chat-card chat-question">
      <span className="sr-only">사이다 질문:</span>
      <span className="chat-card-icon" aria-hidden="true"><MessageCircleQuestion /></span>
      <div className="chat-card-body">
        <p className="chat-card-title">{q.taskTitle}</p>
        <p className="chat-card-line">{ask} <span className="muted small">{why}</span></p>
        <div className="chip-group" role="group" aria-label={ask}>
          {q.field === "assignee" && board.members.map((m) => <button key={m.userId} type="button" className="chip chip-sm" disabled={sending} onClick={() => answer({ assigneeUserId: m.userId })}>{m.name ?? "닉네임 없음"}{m.isMe ? " (나)" : ""}</button>)}
          {q.field === "due" && (
            <>
              <label className="sr-only" htmlFor={`due-${q.id}`}>마감 날짜</label>
              <input id={`due-${q.id}`} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
              <button type="button" className="chip chip-sm" disabled={!due || sending} onClick={() => answer({ due })}>이 날짜로</button>
            </>
          )}
          {q.field === "done" && (
            <>
              <button type="button" className="chip chip-sm" disabled={sending} onClick={() => answer({ done: true })}>끝났어요</button>
              <button type="button" className="chip chip-sm" disabled={sending} onClick={() => answer({ done: false })}>아직이에요</button>
            </>
          )}
          <button type="button" className="chip chip-sm" disabled={sending} onClick={() => answer({ unknown: true })}>모르겠어요</button>
        </div>
        {msg && <p className="small give-msg is-warn" role="alert">{msg}</p>}
      </div>
    </li>
  );
}

// 결과물을 낸 담당자에게 한 번만: "끝남으로 바꿀까요?"(P9). [끝남으로 바꾸기]는 내 업무 상태 고치기와 같고(기록·되돌리기),
// [아직이에요]는 이 브라우저에서만 버튼을 접는다(다시 묻지 않음 — 서버의 같은 업무 요청은 하나뿐)
function AskDone({ n, onDone }: { n: MyNudge; onDone: () => Promise<void> }) {
  const a = n.askDone!;
  const key = `saida.askDone.${n.id}`;
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 이 브라우저에서 접어 둔 질문인지 읽음
    try { setHidden(localStorage.getItem(key) === "1"); } catch { /* 저장소를 못 쓰면 그대로 보임 */ }
  }, [key]);
  if (a.taskStatus === "done") return <p className="chat-card-line muted small">이 일은 끝남으로 되어 있어요.</p>;
  if (a.taskStatus === null || hidden) return msg ? <p className="chat-card-line small">{msg}</p> : null;
  async function done() {
    setBusy(true);
    const r = await api(`/api/teams/${a.teamId}/items`, json("PATCH", { entity: "task", id: a.taskId, set: { status: "done" } }));
    setBusy(false);
    if (r.http === 200) { setMsg("끝남으로 바꿨어요. 팀 현황에서 되돌릴 수 있어요."); setHidden(true); await onDone(); }
    else setMsg(r.body.message);
  }
  function later() {
    try { localStorage.setItem(key, "1"); } catch { /* 저장 못 해도 이번엔 접음 */ }
    setHidden(true);
    setMsg("그대로 둘게요.");
  }
  return (
    <div className="btn-row">
      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={done}>끝남으로 바꾸기</button>
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={later}>아직이에요</button>
      {msg && <p className="small give-msg is-warn" role="alert">{msg}</p>}
    </div>
  );
}

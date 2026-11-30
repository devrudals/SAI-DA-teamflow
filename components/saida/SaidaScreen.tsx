"use client";

// 사이다 화면(로그인 뒤 첫 화면). 넓은 화면: 왼쪽 사이다와 대화 + 오른쪽 팀 현황. 휴대폰: 대화 + 요약 카드("팀 현황 보기").
// 예전 '내 화면'의 내 업무·요청은 사이다가 대화로 알려 준다(숫자는 데이터에서만, AI 없음).
// 정식 화면과 /demo가 같은 부품을 쓴다(데이터 통로만 다름, lib/client/source.tsx).
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowUp, Bell, CalendarCheck, FileUp, HeartHandshake, MessageCircleQuestion, Paperclip, Volume2, VolumeX } from "lucide-react";
import { LiveSaida } from "@/components/saida/LiveSaida";
import { api } from "@/lib/client/teams";
import { armSound, play, setSoundOn, soundOn } from "@/lib/client/sound";
import { moodFor } from "@/lib/saida/mood";
import { DEMO_TODAY } from "@/lib/demo/board";
import { TeamPanel } from "@/components/team/TeamPanel";
import { UploadFlow } from "@/components/UploadFlow";
import { ErrorCard, LoadingCard, NoTeamCard, SignInCard, TeamPicker } from "@/components/RealState";
import { useBoard, useMine, useSource, useToday } from "@/lib/client/source";
import { boardIsEmpty, weekTodo } from "@/lib/model/board";
import { briefLine, myOpenTasks, weekReply } from "@/lib/saida/brief";
import { formatDateTime } from "@/lib/format";

export function SaidaScreen() {
  return (
    <Suspense fallback={<LoadingCard />}>
      <SaidaScreenInner />
    </Suspense>
  );
}

function SaidaScreenInner() {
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
              iConsented={mine.team.iConsented} onTeamChanged={mine.reload} onBoardChanged={reload} />
          ) : <LoadingCard />}
        </section>
        <aside className="board-pane" aria-label="팀 현황">
          {board && today ? <TeamPanel board={board} today={today} figure={false} compact /> : <LoadingCard />}
        </aside>
      </div>
    </>
  );
}

type Answer = {
  answer: string;
  proposals: { type: string; id: string; summary: string }[];
  needsConfirmation: boolean;
  evidence: { messages: { id: string; at: string; sender: string; text: string }[]; tasks: { id: string; title: string; due: string | null; status: string }[] };
  toolsUsed: { name: string; ok: boolean }[];
};
type Item = { id: string; role: "user" | "saida"; text: string; answer?: Answer; rows?: { id: string; label: string; title: string; due: string | null }[]; error?: boolean };

const MAX_LEN = 1000;
const MAX_KEPT = 40;
const PROPOSAL_LINK: Record<string, string> = { letter_draft: "/letters/new?draft=", task_change: "/home?give=1", reminder: "/letters" };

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
function TypedText({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 글이 바뀌면 처음부터 다시 씀
    setN(0);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce") { setN(text.length); return; }
    const id = window.setInterval(() => setN((v) => (v >= text.length ? v : v + 1)), 55);
    return () => window.clearInterval(id);
  }, [text]);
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

export function Talk({ board, today, myId, nudges, kakaoOff, iConsented, onTeamChanged, onBoardChanged, compact = false }: {
  board: NonNullable<ReturnType<typeof useBoard>["board"]>;
  today: string;
  myId: string;
  nudges: ReturnType<typeof useMine>["nudges"];
  kakaoOff: boolean;
  iConsented: boolean;
  onTeamChanged: () => Promise<void>;
  onBoardChanged: () => Promise<void>;
  compact?: boolean; // 아래에서 올라오는 대화 시트(따라다니는 작은 사이다가 이미 있으므로 큰 사이다를 그리지 않음)
}) {
  const { demo, base } = useSource();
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
  const seq = useRef(0);
  const logRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 같은 탭에서 나눈 대화를 다시 보여 줌(브라우저 저장소는 화면이 뜬 뒤에만 읽음)
    setItems(readKept(key));
    if (params.get("give") === "1") setGiving(true);
    // 저장된 대화를 읽은 다음부터 크기 변화를 움직임으로 보여 준다(처음 그릴 때 튀지 않게)
    requestAnimationFrame(() => setReady(true));
  }, [key, params]);

  useEffect(() => {
    logRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [items.length, pending]);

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
      api<BriefData>(`/api/teams/${board.teamId}/brief`).then((r) => {
        if (r.body.data) setBrief(r.body.data);
        api(`/api/teams/${board.teamId}/brief`, { method: "POST" });
      });
    }
    // 첫 만남 '퐁'은 이 기기에서 한 번만
    try {
      if (localStorage.getItem("saida.met") !== "1") { setFirst(true); localStorage.setItem("saida.met", "1"); }
    } catch { /* 저장할 수 없으면 생략 */ }
  }, [board.teamId, compact, demo, mine, today]);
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
      ? { role: "saida", text: body.data.answer, answer: body.data }
      : { role: "saida", text: `답하지 못했어요. ${body?.message ?? "서버에 연결하지 못했어요."}`, error: true });
    setPending(false);
  }

  // 대화가 비면 사이다가 무대 가운데에 크게, 대화가 시작되면 위쪽 작은 아바타로(설계 §4.1)
  const started = items.length > 0;
  const heroText = pending ? "기록을 확인하고 있어요…" : briefText;
  const lastSaida = [...items].reverse().find((i) => i.role === "saida");
  const speaking = pending ? "" : lastSaida ? lastSaida.text : heroText;
  const hasChanges = !!brief && !brief.firstVisit && (brief.changed > 0 || brief.myDueToday > 0);

  // 파일을 끌어오면 사이다가 반긴다. 놓으면 건네기 칸을 연다
  const drag = {
    onDragEnter: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } },
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragging(false); setGiving(true); },
  };

  return (
    <div className={`talk ${ready ? "is-ready" : ""} ${dragging ? "is-dragging" : ""} ${compact ? "is-compact" : ""}`} {...drag}>
      {!compact && (
        <div className={`talk-hero ${started ? "is-avatar" : "is-stage"} ${first ? "is-first" : ""}`}>
          <div className="hero-figure">
            <LiveSaida size={200} base={boardIsEmpty(board) ? "empty" : "idle"} mood={mood} pose={pending ? "thinking" : undefined} dragging={dragging} speaking={speaking} label="사이다" />
          </div>
          <p className="bubble" role="status"><TypedText text={dragging ? "여기에 놓아 주세요!" : heroText} /></p>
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
        <button type="button" className="chip chip-lg" aria-expanded={giving} onClick={() => setGiving((v) => !v)}><FileUp aria-hidden="true" className="chip-icon" />대화 파일 건네기</button>
        <Link className="chip chip-lg" href={`${base}/letters/new`}><HeartHandshake aria-hidden="true" className="chip-icon" />하기 어려운 말 전하기</Link>
        <button type="button" className="chip chip-lg" onClick={askWeek}><CalendarCheck aria-hidden="true" className="chip-icon" />이번 주 내 할 일</button>
      </div>

      {/* 휴대폰: 팀 현황 대신 요약 카드 */}
      <Link className="board-summary" href={`${base}/team`}>
        <span className="board-summary-text"><strong>팀 현황</strong><span>이번 주 할 일 <b className="num">{todo.length}</b>개</span>{checks > 0 && <span>확인 필요 <b className="num">{checks}</b>개</span>}</span>
        <span className="link">팀 현황 보기</span>
      </Link>

      {giving && (
        <div className="give">
          {demo ? (
            <p className="chat-msg chat-saida">(예시) 예시 화면에서는 파일을 읽거나 저장하지 않아요. 오른쪽 팀 현황이 파일을 정리한 예시 결과예요.</p>
          ) : (
            <UploadFlow teamId={board.teamId} iConsented={iConsented} onTeamChanged={onTeamChanged} onChanged={onBoardChanged} figure={false} />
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
        {nudges.slice(0, 3).map((n) => {
          const Icon = n.kind === "opinion_request" ? MessageCircleQuestion : Bell;
          return (
            <li key={n.id} className="chat-card">
              <span className="sr-only">사이다:</span>
              <span className="chat-card-icon" aria-hidden="true"><Icon /></span>
              <div className="chat-card-body">
                <p className="chat-card-title">{n.topic}</p>
                {n.body && <p className="chat-card-line">{n.body}</p>}
                <p className="chat-card-meta">
                  <span>{n.kind === "opinion_request" ? "의견 요청" : "리마인드"}</span>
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
          </li>
        ))}
        {pending && <li className="chat-msg chat-saida chat-pending"><p>사이다가 기록을 확인하고 있어요…(최대 30초)</p></li>}
      </ol>

      <form className="chat-form" onSubmit={send}>
        <div className="chat-pill">
          <button type="button" className="pill-icon-btn" aria-label="대화 파일 첨부" aria-expanded={giving} onClick={() => setGiving((v) => !v)}><Paperclip aria-hidden="true" /></button>
          <label className="sr-only" htmlFor="chat-input">사이다에게 보낼 메시지</label>
          <textarea id="chat-input" rows={1} maxLength={MAX_LEN} placeholder="예: 담당자 없는 업무 있어?" value={text} onChange={(e) => setText(e.target.value)}
            aria-describedby="chat-help"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} />
          <button type="submit" className="pill-send" aria-label="보내기" disabled={pending || !text.trim()}><ArrowUp aria-hidden="true" /></button>
        </div>
        <p className="field-help chat-help" id="chat-help">{demo ? "예시 화면: 미리 준비된 답만 보여 줘요." : "질문하면 AI를 써요. 사이다는 확인하고 제안만 해요. Shift+Enter는 줄바꿈이에요."}</p>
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

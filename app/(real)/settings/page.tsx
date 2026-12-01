"use client";

// 화면 7. 설정(실제 데이터): 카톡 알림(「나에게 보내기」), 참여 요청, 알림 받지 않는 시간, 로그아웃, 내 데이터 삭제(탈퇴)
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { ErrorCard, LoadingCard, SignInCard } from "@/components/RealState";
import { api, json } from "@/lib/client/teams";

type Me = {
  id: string;
  nickname: string | null;
  participationRequests: boolean;
  kakao: { connected: false } | { connected: true; talkMessageConsented: boolean; notifyEnabled: boolean; quietHours: { from: number; to: number } | null; quietHoursIsDefault: boolean };
};
type Preview = { blockingTeams: { id: string; name: string; members: number }[]; teams: number; letterOriginals: number; deliveredLetters: number; receivedLetters: number; linkedMessages: number; kakaoConnected: boolean };

// 알림 받지 않는 시간 프리셋(사용자 결정). 23~9시가 기본값.
const PRESETS = [
  { id: "23-9", label: "밤 11시~아침 9시 (기본)", value: "default" as const, from: 23, to: 9 },
  { id: "22-8", label: "밤 10시~아침 8시", value: { from: 22, to: 8 }, from: 22, to: 8 },
  { id: "0-7", label: "밤 12시~아침 7시", value: { from: 0, to: 7 }, from: 0, to: 7 },
  { id: "off", label: "끄기 (언제든 받기)", value: null, from: -1, to: -1 },
];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number) => (h === 0 ? "밤 12시" : h < 12 ? `오전 ${h}시` : h === 12 ? "낮 12시" : `오후 ${h - 12}시`);

export default function SettingsPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [choice, setChoice] = useState("23-9");
  const [custom, setCustom] = useState({ from: 23, to: 9 });

  const load = useCallback(async () => {
    const r = await api<Me>("/api/me");
    if (r.http === 401) return setState("signed-out");
    if (!r.body.data) return setState("error");
    setMe(r.body.data);
    const k = r.body.data.kakao;
    if (k.connected) {
      const q = k.quietHours;
      const preset = q === null ? "off" : k.quietHoursIsDefault ? "23-9" : PRESETS.find((p) => p.from === q.from && p.to === q.to)?.id ?? "custom";
      setChoice(preset);
      if (q) setCustom(q);
    }
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 내 설정을 불러옴
    load();
  }, [load]);

  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    const r = await api("/api/settings/notify", json("POST", patch));
    setMsg(r.body.message);
    setBusy(false);
    await load();
  }

  async function saveQuiet() {
    const p = PRESETS.find((x) => x.id === choice);
    await save({ quietHours: p ? p.value : { from: custom.from, to: custom.to } });
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/");
    router.refresh();
  }

  const k = me?.kakao.connected ? me.kakao : null;

  return (
    <>
      <PageTitle title="설정" desc="알림 받는 방법과 내 데이터를 관리해요." />
      {state === "loading" && <LoadingCard />}
      {state === "error" && <ErrorCard onRetry={load} />}
      {state === "signed-out" && <SignInCard next="/settings" />}

      {state === "ready" && me && (
        <>
          <Card title="카톡 알림" action={<Badge tone={k?.talkMessageConsented && k.notifyEnabled ? "success" : "neutral"}>{k?.talkMessageConsented ? (k.notifyEnabled ? "켜짐" : "꺼짐") : "동의 안 함"}</Badge>}>
            {!k?.talkMessageConsented ? (
              <>
                <StatusFigure mood="default" size={48}>
                  <p>지금은 알림이 웹 편지함으로만 와요. 카톡으로 받으려면 메시지 전송 동의가 필요해요.</p>
                </StatusFigure>
                <a className="btn btn-kakao" href="/api/auth/kakao/login?scope=talk_message&next=/settings">카카오톡 메시지 전송 동의하기</a>
              </>
            ) : (
              <label className="switch">
                <input type="checkbox" role="switch" checked={k.notifyEnabled} disabled={busy} onChange={(e) => save({ kakaoEnabled: e.target.checked })} />
                <span>카톡 알림 받기</span>
              </label>
            )}
            {k?.talkMessageConsented && k.notifyEnabled && <KakaoTest />}
            <details className="more">
              <summary>자세히</summary>
              <p className="field-help">리마인드와 편지 도착 알림을 내 카카오톡 &lsquo;나와의 채팅방&rsquo;으로 보내요. 편지 내용은 카톡에 넣지 않아요. 동의하지 않았거나 꺼 두면 웹 편지함으로만 전달돼요.</p>
            </details>
          </Card>

          {k && (
            <Card title="알림 받지 않는 시간">
              <fieldset className="choices">
                <legend className="sr-only">알림 받지 않는 시간</legend>
                {PRESETS.map((p) => (
                  <label key={p.id} className="choice">
                    <input type="radio" name="quiet" checked={choice === p.id} onChange={() => setChoice(p.id)} />
                    <span>{p.label}</span>
                  </label>
                ))}
                <label className="choice">
                  <input type="radio" name="quiet" checked={choice === "custom"} onChange={() => setChoice("custom")} />
                  <span>직접 설정</span>
                </label>
              </fieldset>
              {choice === "custom" && (
                <div className="field-row">
                  <label className="field">
                    <span className="field-label">시작</span>
                    <select value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: Number(e.target.value) }))}>
                      {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">끝</span>
                    <select value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: Number(e.target.value) }))}>
                      {HOURS.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                    </select>
                  </label>
                </div>
              )}
              <button type="button" className="btn btn-secondary" disabled={busy || (choice === "custom" && custom.from === custom.to)} onClick={saveQuiet}>저장</button>
              <p className="field-help">이 시간에 생긴 알림은 다음 날 아침 9시대에 카톡으로 가요. 웹 편지함에는 바로 들어와요.</p>
            </Card>
          )}

          <Card title="참여 요청 받기">
            <label className="switch">
              <input type="checkbox" role="switch" checked={me.participationRequests} disabled={busy} onChange={(e) => save({ participationRequests: e.target.checked })} />
              <span>&ldquo;(논의 후) 의견을 주세요!&rdquo; 요청 받기</span>
            </label>
            <p className="field-help">하루 1번까지 와요. 평가가 아니고, 다른 사람은 내가 받았는지 볼 수 없어요.</p>
          </Card>
          {msg && <p className="field-help" aria-live="polite">{msg}</p>}

          <Card title="계정">
            <p>{me.nickname ?? "닉네임 정보 없음"} 님으로 로그인했어요.</p>
            <div className="btn-row"><button type="button" className="btn btn-ghost" onClick={logout}>로그아웃</button></div>
          </Card>

          <DeleteMe />
        </>
      )}
    </>
  );
}

// 카톡 「나에게 보내기」가 실제로 도착하는지 확인(본인에게만, 1분에 한 번). 배포 뒤 메시지 속 링크가 열리는지도 여기서 본다
function KakaoTest() {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="btn-row">
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={async () => {
        setBusy(true);
        const r = await api<{ status: string; message: string }>("/api/kakao/test-message", { method: "POST" });
        setMsg(r.body.data?.message ?? r.body.message);
        setBusy(false);
      }}>나에게 테스트 메시지 보내기</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </div>
  );
}

function DeleteMe() {
  const [p, setP] = useState<Preview | null>(null);
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  async function openConfirm() {
    setOpen(true);
    const r = await api<Preview>("/api/me/deletion");
    setP(r.body.data);
  }

  async function remove() {
    setBusy(true);
    setErr("");
    const r = await api<{ unlink: string }>("/api/me", json("DELETE", { confirm: true }));
    setBusy(false);
    if (r.body.status === "ok") return setDone(r.body.message);
    setErr(r.body.message);
  }

  if (done) {
    return (
      <Card>
        <StatusFigure mood="sleep" size={56}>
          <p><strong>그동안 함께해서 고마웠어요.</strong></p>
          <p className="muted small">{done}</p>
        </StatusFigure>
        <div className="btn-row"><Link className="btn btn-secondary" href="/">처음 화면으로</Link></div>
      </Card>
    );
  }

  return (
    <Card title="내 데이터 삭제(탈퇴)">
      {!open ? (
        <>
          <p className="muted small">지우기 전에 무엇이 지워지고 남는지 먼저 보여 드려요.</p>
          <button type="button" className="btn btn-danger-ghost" onClick={openConfirm}>내 데이터 삭제</button>
        </>
      ) : !p ? <p role="status">확인하는 중…</p> : p.blockingTeams.length > 0 ? (
        <>
          <Callout tone="warning" title="먼저 정리해야 할 팀이 있어요">
            내가 유일한 팀장인 팀이 있어 아직 탈퇴할 수 없어요. 다른 팀원을 팀장으로 지정하거나 팀을 삭제해 주세요.
          </Callout>
          <ul className="bullet">{p.blockingTeams.map((t) => <li key={t.id}>{t.name} (팀원 {t.members}명)</li>)}</ul>
          <div className="btn-row">
            <Link className="btn btn-secondary" href="/teams/new">팀장 지정·팀 삭제하러 가기</Link>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>닫기</button>
          </div>
        </>
      ) : (
        <div className="delete-confirm">
          <p><strong>탈퇴하면 이렇게 돼요.</strong></p>
          <p className="sub-title">지워지는 것</p>
          <ul className="bullet small">
            <li>내 계정과 카카오 토큰. 카카오 연결 끊기도 함께 해요{p.kakaoConnected ? "" : "(지금은 연결된 토큰이 없어요)"}.</li>
            <li>내가 쓴 편지 원문 {p.letterOriginals}통(보내지 않은 초안·보류 편지는 통째로 지워져요)</li>
            <li>내가 받은 편지 {p.receivedLetters}통, 나에게 온 요청·리마인드, 사이다와 나눈 대화 기록</li>
            <li>팀 {p.teams}곳의 팀 참여 정보와 분석 동의</li>
          </ul>
          <p className="sub-title">남는 것</p>
          <ul className="bullet small">
            <li>이미 전달된 편지 {p.deliveredLetters}통의 순화본은 받은 사람 편지함에 남아요. 나와의 연결 정보는 지워져 &lsquo;탈퇴한 팀원&rsquo;으로 보여요.</li>
            <li>팀 대화 기록 속 내 메시지 {p.linkedMessages}개는 팀 데이터라 남아요. 나와의 연결만 끊겨요. 지우려면 팀장이 팀 데이터를 삭제해야 해요.</li>
          </ul>
          <label className="choice">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>위 내용을 확인했고, 되돌릴 수 없다는 것을 알아요</span>
          </label>
          {err && <p className="field-error" role="alert">{err}</p>}
          <div className="btn-row">
            <button type="button" className="btn btn-danger" disabled={busy || !checked} onClick={remove}>탈퇴하기</button>
            <button type="button" className="btn btn-ghost" onClick={() => { setOpen(false); setChecked(false); }}>취소</button>
          </div>
        </div>
      )}
    </Card>
  );
}

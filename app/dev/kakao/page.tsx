"use client";

// 개발용: 카카오 로그인·「나에게 보내기」 실제 연동 확인 페이지(가상 데이터 아님)
import { useCallback, useEffect, useState } from "react";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/format";

type Me = {
  id: string;
  nickname: string | null;
  participationRequests: boolean;
  kakao:
    | { connected: false }
    | { connected: true; talkMessageConsented: boolean; notifyEnabled: boolean; quietHours: { from: number; to: number } | null; quietHoursIsDefault: boolean; accessExpiresAt: string; refreshExpiresAt: string | null };
};
type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type SendResult = { status: "sent" | "skipped" | "failed"; reason?: string; message: string };

const HOURS = Array.from({ length: 24 }, (_, h) => h);

async function api<T>(path: string, init?: RequestInit): Promise<{ http: number; body: Api<T> }> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  return { http: res.status, body: (await res.json()) as Api<T> };
}

export default function KakaoDevPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [quiet, setQuiet] = useState<{ from: string; to: string }>({ from: "", to: "" });
  const [cron, setCron] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    try {
      const r = await api<Me>("/api/me");
      if (r.http === 401) return setState("signed-out");
      if (r.body.status !== "ok" || !r.body.data) throw new Error(r.body.message);
      setMe(r.body.data);
      const k = r.body.data.kakao;
      setQuiet(k.connected && k.quietHours ? { from: String(k.quietHours.from), to: String(k.quietHours.to) } : { from: "", to: "" }); // 빈 값 = 알림 금지 시간 끔
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 내 정보를 불러옴
    load();
  }, [load]);

  async function saveNotify(patch: Record<string, unknown>) {
    setBusy(true);
    setMsg("");
    const r = await api("/api/settings/notify", { method: "POST", body: JSON.stringify(patch) });
    setMsg(r.body.message);
    setBusy(false);
    await load();
  }

  async function sendTest() {
    setBusy(true);
    setResult(null);
    const r = await api<SendResult>("/api/kakao/test-message", { method: "POST" });
    setResult(r.body.data ?? { status: "failed", message: r.body.message });
    setBusy(false);
  }

  async function runCron() {
    setBusy(true);
    setCron("");
    const r = await api<{ daily: { notices: number; deadlineNudges: number; kakao: Record<string, number> }; participationCreated: number }>("/api/dev/cron", { method: "POST" });
    setCron(r.body.data ? `${r.body.message} 팀 공지 ${r.body.data.daily.notices} · 내 마감 리마인드 ${r.body.data.daily.deadlineNudges} · 참여 요청 ${r.body.data.participationCreated} · 카톡 ${JSON.stringify(r.body.data.daily.kakao)}` : r.body.message);
    setBusy(false);
  }

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    await load();
  }

  const k = me?.kakao.connected ? me.kakao : null;

  return (
    <main className="content" id="main">
      <PageTitle title="카카오 연동 확인 (개발용)" desc={<>이 페이지는 <strong>실제 데이터</strong>예요. 카카오 로그인과 「나에게 보내기」가 실제로 되는지 확인해요.</>} />
      <div><Badge tone="success">실제 데이터</Badge></div>

      {state === "loading" && <Card><p role="status">불러오는 중…</p></Card>}
      {state === "error" && <Callout tone="danger" title="정보를 불러오지 못했어요">잠시 후 새로고침해 주세요.</Callout>}

      {state === "signed-out" && (
        <Card title="로그인이 필요해요">
          <a className="btn btn-kakao" href="/api/auth/kakao/login?next=/dev/kakao">카카오로 로그인</a>
        </Card>
      )}

      {state === "ready" && me && (
        <>
          <Card title="로그인 상태" action={<button type="button" className="btn btn-ghost btn-sm" onClick={logout}>로그아웃</button>}>
            <p>닉네임: {me.nickname ?? <span className="missing">정보 없음</span>}</p>
            <p className="muted small">사용자 ID {me.id}</p>
            {k ? (
              <p className="muted small">
                카카오 토큰 만료: 액세스 {formatDateTime(k.accessExpiresAt)} · 리프레시 {k.refreshExpiresAt ? formatDateTime(k.refreshExpiresAt) : "정보 없음"} (만료되면 자동 갱신)
              </p>
            ) : (
              <p className="muted small">카카오 토큰 없음</p>
            )}
          </Card>

          <Card title="카카오톡 메시지 전송 동의" action={<Badge tone={k?.talkMessageConsented ? "success" : "warning"}>{k?.talkMessageConsented ? "동의함" : "동의 안 함"}</Badge>}>
            {!k?.talkMessageConsented && (
              <>
                <p>「나에게 보내기」 알림을 받으려면 카카오톡 메시지 전송 동의가 필요해요.</p>
                <a className="btn btn-kakao" href="/api/auth/kakao/login?scope=talk_message&next=/dev/kakao">메시지 전송 동의하기</a>
              </>
            )}
            {k?.talkMessageConsented && (
              <label className="switch">
                <input type="checkbox" role="switch" checked={k.notifyEnabled} disabled={busy} onChange={(e) => saveNotify({ kakaoEnabled: e.target.checked })} />
                <span>카톡 알림 받기 ({k.notifyEnabled ? "켜짐" : "꺼짐"})</span>
              </label>
            )}
          </Card>

          <Card title="참여 요청 받기">
            <p className="field-help">대화 분석 후 내가 빠진 논의가 있으면 &ldquo;(논의 후) 의견을 주세요!&rdquo;를 하루 1번까지 보내요. 평가가 아니고, 다른 사람은 내가 받았는지 볼 수 없어요.</p>
            <label className="switch">
              <input type="checkbox" role="switch" checked={me.participationRequests} disabled={busy} onChange={(e) => saveNotify({ participationRequests: e.target.checked })} />
              <span>참여 요청 받기 ({me.participationRequests ? "켜짐" : "꺼짐"})</span>
            </label>
          </Card>

          {k && (
            <Card title="알림 받지 않는 시간" action={<Badge tone="neutral">{k.quietHours ? `${k.quietHours.from}시~${k.quietHours.to}시${k.quietHoursIsDefault ? " (기본값)" : ""}` : "꺼짐"}</Badge>}>
              <div className="field-row">
                <label className="field">
                  <span className="field-label">시작</span>
                  <select value={quiet.from} onChange={(e) => setQuiet((q) => ({ ...q, from: e.target.value }))}>
                    <option value="">끄기</option>
                    {HOURS.map((h) => <option key={h} value={h}>{h}시</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">끝</span>
                  <select value={quiet.to} onChange={(e) => setQuiet((q) => ({ ...q, to: e.target.value }))}>
                    <option value="">끄기</option>
                    {HOURS.map((h) => <option key={h} value={h}>{h}시</option>)}
                  </select>
                </label>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => saveNotify({ quietHours: "default" })}>기본값(23시~9시)으로</button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || (quiet.from === "") !== (quiet.to === "")}
                onClick={() => saveNotify({ quietHours: quiet.from === "" ? null : { from: Number(quiet.from), to: Number(quiet.to) } })}
              >
                저장
              </button>
            </Card>
          )}

          <Card title="나에게 테스트 메시지 보내기">
            <p className="field-help">내 카카오톡 &lsquo;나와의 채팅방&rsquo;으로만 가요. 1분에 한 번 보낼 수 있어요. 로컬에서는 카카오 [웹 도메인]에 localhost를 등록할 수 없어 메시지 속 링크가 열리지 않을 수 있어요.</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={sendTest}>테스트 메시지 보내기</button>
            {result && (
              <Callout tone={result.status === "sent" ? "info" : result.status === "skipped" ? "warning" : "danger"} title={result.status === "sent" ? "보냄" : result.status === "skipped" ? "보내지 않음" : "실패"}>
                {result.message}
                {result.status === "sent" && " 카카오톡에서 실제로 도착했는지 확인해 주세요."}
              </Callout>
            )}
          </Card>
          <Card title="Cron 수동 실행 (개발용)">
            <p className="field-help">배포에서는 Vercel Cron이 하루 1번(한국 시각 9시대) 실행해요. 여기서는 내가 속한 팀만 대상으로 지금 바로 실행해요: 마감 D-1·당일 공지, 내 업무 리마인드, 밀린 카톡, 최근 24시간 분석 기준 참여 요청.</p>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={runCron}>Cron 지금 실행</button>
            {cron && <p className="field-help" aria-live="polite">{cron}</p>}
          </Card>
          <p className="field-help" aria-live="polite">{msg}</p>
        </>
      )}
    </main>
  );
}

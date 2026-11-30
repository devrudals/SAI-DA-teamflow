"use client";

// 화면 6. 마음의 편지 쓰기(실제 데이터): 털어놓기 → AI 순화안 검토 → 승인 후 보내기.
// AI가 실패하면 예시를 꾸며내지 않고 실패 이유를 보여 준다.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Callout, Card, PageTitle } from "@/components/ui";
import { StatusFigure } from "@/components/Saida";
import { LETTER_SAMPLES } from "@/lib/letters/samples";

type Api<T> = { status: "ok" | "error"; data: T | null; message: string };
type Team = { id: string; name: string };
type Member = { userId: string; nickname: string | null; isMe: boolean };
type Draft = {
  id: string;
  original: string;
  softened: string | null;
  changes: { from: string; to: string; reason: string }[];
  keptRequests: string[];
  warnings: string[];
  anonymous: boolean;
  toTeam: boolean;
  recipientNickname: string | null;
  status: string;
  risk: { flagged: boolean; reason: string | null; policy: { guidanceTitle: string; choices: { proceed: string; cancel: string } } | null };
};
type Step = "write" | "risk" | "review" | "sent" | "cancelled";
const MAX_LEN = 1000;

async function api<T>(path: string, init?: RequestInit): Promise<{ http: number; body: Api<T> }> {
  const res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  return { http: res.status, body: (await res.json()) as Api<T> };
}

export default function NewLetterPage() {
  const [load, setLoad] = useState<"loading" | "ready" | "signed-out" | "no-team" | "error">("loading");
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [step, setStep] = useState<Step>("write");
  const [text, setText] = useState("");
  const [recipient, setRecipient] = useState("");
  const [anonymous, setAnonymous] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [softened, setSoftened] = useState("");
  const [riskAck, setRiskAck] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const loadTeams = useCallback(async () => {
    const r = await api<{ items: Team[] }>("/api/teams");
    if (r.http === 401) return setLoad("signed-out");
    if (r.body.status !== "ok" || !r.body.data) return setLoad("error");
    setTeams(r.body.data.items);
    if (!r.body.data.items.length) return setLoad("no-team");
    setTeamId((cur) => cur || r.body.data!.items[0].id);
    setLoad("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 내 팀을 불러옴
    loadTeams();
  }, [loadTeams]);

  useEffect(() => {
    if (!teamId) return;
    api<{ items: Member[] }>(`/api/teams/${teamId}/members`).then((r) => setMembers((r.body.data?.items ?? []).filter((m) => !m.isMe)));
  }, [teamId]);

  const recipientLabel = draft ? (draft.toTeam ? "팀 전체" : draft.recipientNickname ?? "선택한 팀원") : recipient === "team" ? "팀 전체" : members.find((m) => m.userId === recipient)?.nickname ?? "선택한 팀원";

  // 사이다 챗이 만든 초안 열기(/letters/new?draft=<id>): 보낸 사람 본인 것만 열린다(아니면 404)
  useEffect(() => {
    if (load !== "ready") return;
    const id = new URLSearchParams(window.location.search).get("draft");
    if (!id || draft) return;
    api<Draft>(`/api/letters/${id}`).then((r) => {
      if (r.body.status !== "ok" || !r.body.data) return setError(`초안을 열지 못했어요. ${r.body.message}`);
      if (r.body.data.status !== "draft") return setError("이미 보냈거나 보내지 않기로 한 편지예요.");
      setText(r.body.data.original);
      applyDraft(r.body.data);
      setStep(r.body.data.risk.flagged ? "risk" : "review");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 화면이 준비됐을 때 한 번만
  }, [load]);

  function applyDraft(d: Draft) {
    setDraft(d);
    setSoftened(d.softened ?? "");
    setConfirmed(false);
  }

  async function requestSoften() {
    setBusy(true);
    setError("");
    setNote("");
    const r = await api<Draft>("/api/letters/draft", {
      method: "POST",
      body: JSON.stringify({ teamId, text, recipient: recipient === "team" ? { type: "team" } : { type: "member", memberId: recipient }, anonymous }),
    });
    setBusy(false);
    if (r.http !== 201 || !r.body.data) return setError(r.body.message); // 실패 이유만, 결과를 꾸며내지 않음
    applyDraft(r.body.data);
    setRiskAck(false);
    setStep(r.body.data.risk.flagged ? "risk" : "review");
  }

  async function resoften() {
    if (!draft) return;
    setBusy(true);
    setError("");
    const r = await api<Draft>(`/api/letters/${draft.id}/soften`, { method: "POST" });
    setBusy(false);
    if (r.body.status !== "ok" || !r.body.data) return setError(r.body.message);
    applyDraft(r.body.data);
    setNote("다시 다듬었어요.");
  }

  async function saveEdit() {
    if (!draft) return;
    setBusy(true);
    const r = await api<Draft>(`/api/letters/${draft.id}`, { method: "PATCH", body: JSON.stringify({ softened }) });
    setBusy(false);
    if (r.body.status !== "ok" || !r.body.data) return setError(r.body.message);
    applyDraft(r.body.data);
    setNote("고친 순화본을 저장했어요.");
  }

  async function holdDraft(next: Step) {
    if (draft) await api(`/api/letters/${draft.id}/hold`, { method: "POST" });
    setStep(next);
  }

  async function sendLetter() {
    if (!draft) return;
    setBusy(true);
    setError("");
    const r = await api<{ status: string }>(`/api/letters/${draft.id}/send`, {
      method: "POST",
      body: JSON.stringify({ confirm: true, softened, riskAcknowledged: riskAck }),
    });
    setBusy(false);
    if (r.body.status !== "ok") return setError(r.body.message);
    setStep("sent");
  }

  function reset() {
    setStep("write");
    setText("");
    setDraft(null);
    setSoftened("");
    setConfirmed(false);
    setRiskAck(false);
    setError("");
    setNote("");
  }

  const edited = !!draft && softened.trim() !== (draft.softened ?? "").trim();

  return (
    <>
      <PageTitle title="마음의 편지 쓰기" desc="직접 하기 어려운 말을 사이다에게 털어놓으면, 받는 사람이 받아들이기 쉬운 말로 다듬어 '사이다' 이름으로 전해요." />
      <div><Badge tone="success">실제 데이터</Badge></div>

      {load === "loading" && <Card><p role="status">불러오는 중…</p></Card>}
      {load === "error" && <Callout tone="danger" title="정보를 불러오지 못했어요">잠시 후 새로고침해 주세요.</Callout>}
      {load === "signed-out" && (
        <Card title="로그인이 필요해요">
          <a className="btn btn-kakao" href="/api/auth/kakao/login?next=/letters/new">카카오로 로그인</a>
        </Card>
      )}
      {load === "no-team" && (
        <Card title="아직 팀이 없어요">
          <p>편지는 같은 팀의 팀원에게 보낼 수 있어요. <Link className="link" href="/teams/new">팀 만들기·참여</Link></p>
        </Card>
      )}

      {load === "ready" && (
        <>
          <ol className="steps" aria-label="진행 단계">
            {["털어놓기", "검토", "보내기"].map((label, i) => {
              const idx = step === "write" ? 0 : step === "risk" || step === "review" ? 1 : 2;
              return <li key={label} className={i <= idx ? "is-on" : ""}>{label}</li>;
            })}
          </ol>

          {step === "write" && (
            <Card title="1. 털어놓기">
              <StatusFigure mood="talking" size={56}>
                <p>하기 어려운 말, 저에게 먼저 털어놓아 보세요.</p>
                <p className="field-help">원문은 암호화해 저장하고 나만 볼 수 있어요. 받는 사람에게는 내가 승인한 순화본만 가요.</p>
              </StatusFigure>
              {teams.length > 1 && (
                <label className="field">
                  <span className="field-label">팀</span>
                  <select value={teamId} onChange={(e) => { setTeamId(e.target.value); setRecipient(""); }}>
                    {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
              )}
              <div className="chip-group" aria-label="예시 문장">
                {LETTER_SAMPLES.map((s) => (
                  <button key={s.label} type="button" className="chip" onClick={() => { setText(s.text); if (s.toTeam) setRecipient("team"); }}>
                    예시: {s.label}
                  </button>
                ))}
              </div>
              <label className="field">
                <span className="field-label">하고 싶은 말</span>
                <textarea rows={5} maxLength={MAX_LEN} value={text} onChange={(e) => setText(e.target.value)} placeholder="편하게 써 주세요. 거친 표현이어도 괜찮아요." />
                <span className="field-help">{text.length}/{MAX_LEN}자</span>
              </label>
              <label className="field">
                <span className="field-label">받는 사람</span>
                <select value={recipient} onChange={(e) => setRecipient(e.target.value)}>
                  <option value="">선택해 주세요</option>
                  {members.map((m) => <option key={m.userId} value={m.userId}>{m.nickname ?? "닉네임 정보 없음"}</option>)}
                  <option value="team">팀 전체</option>
                </select>
              </label>
              {members.length === 0 && <p className="field-help">팀에 다른 팀원이 아직 없어요. 팀 전체로만 보낼 수 있어요.</p>}
              <label className="checkbox">
                <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
                익명으로 보내기
              </label>
              <Callout tone="info">
                {anonymous ? "익명이어도 작은 팀에서는 내용이나 말투로 보낸 사람이 짐작될 수 있어요. 익명이면 사이다가 짐작할 수 있는 표현을 줄여요." : "보낸 사람이 내 닉네임으로 표시돼요."}
              </Callout>
              <button type="button" className="btn btn-primary" disabled={busy || !text.trim() || !recipient} onClick={requestSoften}>
                {busy ? "사이다가 다듬고 있어요…" : "사이다에게 다듬기 요청"}
              </button>
              {error && (
                <Callout tone="danger" title="다듬지 못했어요">
                  <StatusFigure mood="worried" size={44}>
                    {error} 예시 문장을 대신 보여 주지 않아요. 잠시 후 다시 시도해 주세요.
                  </StatusFigure>
                </Callout>
              )}
            </Card>
          )}

          {step === "risk" && draft?.risk.policy && (
            <Card title="잠깐만요">
              <Callout tone="warning" title={draft.risk.policy.guidanceTitle}>
                <StatusFigure mood="worried" size={48}>{draft.risk.reason ?? "심각한 내용일 수 있어요."}</StatusFigure>
              </Callout>
              <p className="field-help">이 안내와 선택지는 임시 정책이에요. 심각한 내용을 어떻게 처리할지는 팀에서 정한 뒤 바뀔 수 있어요.</p>
              <div className="btn-row">
                <button type="button" className="btn btn-secondary" onClick={() => { setRiskAck(true); setStep("review"); }}>{draft.risk.policy.choices.proceed}</button>
                <button type="button" className="btn btn-ghost" onClick={() => holdDraft("cancelled")}>{draft.risk.policy.choices.cancel}</button>
              </div>
            </Card>
          )}

          {step === "review" && draft && (
            <>
              <Card title="2. 검토 — 원문과 순화본 비교">
                <StatusFigure mood="talking" size={48}><p>이렇게 다듬어 봤어요. 바뀐 부분을 확인해 주세요.</p></StatusFigure>
                <div className="compare">
                  <div>
                    <h3 className="compare-label">원문 <Badge>나만 보기</Badge></h3>
                    <p className="compare-original">{draft.original}</p>
                  </div>
                  <div>
                    <h3 className="compare-label">순화본 <Badge tone="primary">받는 사람에게 갈 내용</Badge></h3>
                    <label className="sr-only" htmlFor="softened">순화본 직접 고치기</label>
                    <textarea id="softened" rows={5} maxLength={MAX_LEN} value={softened} onChange={(e) => { setSoftened(e.target.value); setConfirmed(false); }} />
                    <div className="btn-row">
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !edited || !softened.trim()} onClick={saveEdit}>고친 내용 확인</button>
                    </div>
                  </div>
                </div>

                {draft.warnings.length > 0 && (
                  <Callout tone="warning" title="확인해 주세요">
                    <ul>{draft.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                  </Callout>
                )}

                <h3 className="sub-title">바뀐 부분</h3>
                {draft.changes.length === 0 ? <p className="muted small">바뀐 부분이 없어요.</p> : (
                  <ul className="changes">
                    {draft.changes.map((c, i) => (
                      <li key={i}><p><del>{c.from}</del> → <ins>{c.to}</ins></p><p className="muted small">{c.reason}</p></li>
                    ))}
                  </ul>
                )}
                <h3 className="sub-title">그대로 지킨 요청</h3>
                {draft.keptRequests.length === 0 ? <p className="muted small"><span className="missing">정보 없음</span></p> : (
                  <ul className="kept">{draft.keptRequests.map((k) => <li key={k}>{k}</li>)}</ul>
                )}
                <p className="field-help">위 목록은 사이다가 스스로 적은 것이에요. 원문과 직접 비교해 주세요.</p>

                <div className="btn-row">
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={resoften}>{busy ? "다듬는 중…" : "다시 다듬기"}</button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => holdDraft("write")}>원문 고치기</button>
                </div>
                {note && <p className="field-help" aria-live="polite">{note}</p>}
              </Card>

              <Card title="3. 보내기">
                <p>받는 사람: <strong>{recipientLabel}</strong> ({draft.anonymous ? "익명" : "실명"})</p>
                <label className="checkbox">
                  <input type="checkbox" checked={confirmed} disabled={edited} onChange={(e) => setConfirmed(e.target.checked)} />
                  순화본과 받는 사람을 확인했고, 이대로 보낼게요
                </label>
                {edited && <p className="field-help">고친 내용을 먼저 &lsquo;고친 내용 확인&rsquo;으로 저장해 주세요.</p>}
                <button type="button" className="btn btn-primary" disabled={busy || !confirmed || edited || !softened.trim()} onClick={sendLetter}>승인하고 보내기</button>
                <p className="field-help">승인 전에는 아무에게도 전달되지 않아요. 받는 사람이 읽었는지는 기록하지도, 보여 주지도 않아요. 같은 사람에게는 10분에 한 통만 보낼 수 있어요.</p>
              </Card>
              {error && <Callout tone="danger">{error}</Callout>}
            </>
          )}

          {step === "sent" && (
            <Card title="보냈어요">
              <StatusFigure mood="great" size={56}><p>승인한 순화본을 &lsquo;사이다&rsquo; 이름으로 전했어요.</p></StatusFigure>
              <p className="muted small">받는 사람이 카톡 알림에 동의했다면 편지 내용 없이 &ldquo;사이다에게서 편지가 도착했어요&rdquo;와 링크만 가요.</p>
              <div className="btn-row">
                <Link href="/letters" className="btn btn-secondary">편지함 보기</Link>
                <button type="button" className="btn btn-ghost" onClick={reset}>새 편지 쓰기</button>
              </div>
            </Card>
          )}

          {step === "cancelled" && (
            <Card title="보내지 않았어요">
              <p>편지는 누구에게도 전달되지 않았어요.</p>
              <button type="button" className="btn btn-ghost" onClick={reset}>처음으로</button>
            </Card>
          )}
        </>
      )}
    </>
  );
}

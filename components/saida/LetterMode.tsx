"use client";

// 대화 속 편지 모드(설계 §7): [하기 어려운 말 전하기] → 모드 표시·[나가기] → 받는 사람·익명 고르기 → 털어놓기 → 순화안 카드
// (바뀐 부분·유지한 요청·받는 사람 칩·익명·[다시 다듬기]·[보내기]) → 한 번 더 확인 → 보내면 축하 기포 + "사이다가 전했어요".
// 기존 편지 API·규칙을 그대로 쓴다(원문 암호화·보낸 사람만·승인 전 미전달·읽음 기록 없음·발송 상한·심각한 내용 보류 정책).
// 편지 원문은 일반 대화 기록(sessionStorage)·agent_traces·검색에 남기지 않는다: 이 부품의 상태에만 있고 에이전트 API를 부르지 않는다.
import { useState } from "react";
import { HeartHandshake, LogOut } from "lucide-react";
import { api, json } from "@/lib/client/teams";
import type { BoardMember } from "@/lib/model/board";
import type { LetterDraft } from "@/lib/letters/view";
import { DEMO_LETTER } from "@/lib/demo/scenario";
export { DEMO_LETTER_TEXT } from "@/lib/demo/scenario";

export type { LetterDraft };
type Recipient = { type: "member"; memberId: string } | { type: "team" } | null;

// 모드 표시 줄: 받는 사람·익명을 먼저 고른다(받는 사람을 고르기 전에는 털어놓기를 보내지 않음)
export function LetterBar({ members, recipient, setRecipient, anonymous, setAnonymous, onExit, compact = false }: {
  members: BoardMember[]; recipient: Recipient; setRecipient: (r: Recipient) => void; anonymous: boolean; setAnonymous: (v: boolean) => void; onExit: () => void;
  compact?: boolean; // 순화안 카드가 나온 뒤에는 받는 사람·익명을 카드에서 바꾸므로 줄만 남긴다
}) {
  const others = members.filter((m) => !m.isMe);
  const on = (r: Recipient) => JSON.stringify(r) === JSON.stringify(recipient);
  return (
    <div className="letter-bar" role="region" aria-label="편지 모드">
      <div className="letter-bar-top">
        <p className="letter-mode-pill"><HeartHandshake aria-hidden="true" />편지 모드</p>
        <button type="button" className="chip chip-sm" onClick={onExit}><LogOut aria-hidden="true" className="chip-icon" />나가기</button>
      </div>
      <p className="small">털어놓은 원문은 나만 볼 수 있고 대화 기록에 남지 않아요. 내가 [보내기]를 누르기 전에는 아무에게도 가지 않아요.</p>
      {!compact && <>
      <div className="chip-group" role="group" aria-label="받는 사람">
        <span className="small muted">받는 사람</span>
        {others.map((m) => (
          <button key={m.userId} type="button" className={`chip chip-sm ${on({ type: "member", memberId: m.userId }) ? "is-on" : ""}`} aria-pressed={on({ type: "member", memberId: m.userId })}
            onClick={() => setRecipient({ type: "member", memberId: m.userId })}>{m.name ?? "닉네임 없음"}</button>
        ))}
        <button type="button" className={`chip chip-sm ${on({ type: "team" }) ? "is-on" : ""}`} aria-pressed={on({ type: "team" })} onClick={() => setRecipient({ type: "team" })}>팀 전체</button>
      </div>
      <label className="checkbox small">
        <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
        익명으로 보내기 <span className="muted">(작은 팀에서는 내용·말투로 짐작될 수 있어요)</span>
      </label>
      </>}
    </div>
  );
}

// 순화안 카드
export function LetterCard({ draft, members, demo, onChange, onSent, onHeld }: {
  draft: LetterDraft; members: BoardMember[]; demo: boolean;
  onChange: (d: LetterDraft) => void; onSent: (d: LetterDraft) => void; onHeld: () => void;
}) {
  const [softened, setSoftened] = useState(draft.softened ?? "");
  const [riskAck, setRiskAck] = useState(!draft.risk.flagged);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const others = members.filter((m) => !m.isMe);
  const edited = softened.trim() !== (draft.softened ?? "").trim();
  const recipientLabel = draft.toTeam ? "팀 전체" : draft.recipientNickname ?? "선택한 팀원";

  async function patch(body: Record<string, unknown>, ok: string) {
    if (demo) { onChange({ ...draft, ...("anonymous" in body ? { anonymous: !!body.anonymous } : {}), ...("recipient" in body ? recipientFromBody(body.recipient as Recipient, members) : {}), ...("softened" in body ? { softened: String(body.softened) } : {}) }); setMsg(ok); return; }
    setBusy(true);
    const r = await api<LetterDraft>(`/api/letters/${draft.id}`, json("PATCH", body));
    setBusy(false);
    if (r.body.data) { onChange(r.body.data); setMsg(ok); } else setMsg(r.body.message);
  }
  async function resoften() {
    if (demo) { setMsg("(예시) 예시 화면에서는 AI를 다시 부르지 않아요."); return; }
    setBusy(true);
    const r = await api<LetterDraft>(`/api/letters/${draft.id}/soften`, { method: "POST" });
    setBusy(false);
    if (r.body.data) { onChange(r.body.data); setSoftened(r.body.data.softened ?? ""); setMsg("다시 다듬어 봤어요."); } else setMsg(r.body.message);
  }
  async function send() {
    if (demo) { onSent(draft); return; }
    setBusy(true);
    const r = await api(`/api/letters/${draft.id}/send`, json("POST", { confirm: true, softened, riskAcknowledged: riskAck }));
    setBusy(false);
    if (r.body.status === "ok") onSent(draft);
    else { setMsg(r.body.message); setConfirm(false); }
  }
  async function hold() {
    if (!demo) await api(`/api/letters/${draft.id}/hold`, { method: "POST" });
    onHeld();
  }

  if (draft.risk.flagged && !riskAck && draft.risk.policy) {
    return (
      <li className="chat-card letter-card">
        <div className="chat-card-body">
          <p className="chat-card-title">{draft.risk.policy.guidanceTitle}</p>
          <p className="chat-card-line">{draft.risk.reason ?? "심각한 내용일 수 있어요."}</p>
          <p className="small muted">이 안내와 선택지는 임시 정책이에요. 팀에서 정한 뒤 바뀔 수 있어요.</p>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRiskAck(true)}>{draft.risk.policy.choices.proceed}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={hold}>{draft.risk.policy.choices.cancel}</button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li className="chat-card letter-card" aria-label="순화안">
      <div className="chat-card-body">
        <p className="chat-card-title">이렇게 다듬어 봤어요{demo ? " (예시)" : ""}</p>
        <details className="letter-original">
          <summary>내가 쓴 원문 <span className="pill-mine">나만 보기</span></summary>
          <p>{draft.original}</p>
        </details>
        <label className="field" htmlFor={`lt-${draft.id}`}>
          <span className="field-label">받는 사람에게 갈 순화본</span>
          <textarea id={`lt-${draft.id}`} rows={4} maxLength={1000} value={softened} onChange={(e) => { setSoftened(e.target.value); setConfirm(false); }} />
        </label>
        {edited && <button type="button" className="chip chip-sm" disabled={busy || !softened.trim()} onClick={() => patch({ softened: softened.trim() }, "고친 순화본을 저장했어요.")}>고친 내용 저장</button>}

        {draft.warnings.length > 0 && <ul className="letter-warn small">{draft.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

        <p className="letter-h">바뀐 부분</p>
        {draft.changes.length === 0 ? <p className="small muted">바뀐 부분이 없어요.</p> : (
          <ul className="changes small">{draft.changes.map((c, i) => <li key={i}><p><del>{c.from}</del> → <ins>{c.to}</ins></p><p className="muted">{c.reason}</p></li>)}</ul>
        )}
        <p className="letter-h">그대로 지킨 요청</p>
        {draft.keptRequests.length === 0 ? <p className="small"><span className="missing">정보 없음</span></p> : <ul className="kept small">{draft.keptRequests.map((k) => <li key={k}>{k}</li>)}</ul>}
        <p className="small muted">위 목록은 사이다가 스스로 적은 것이에요. 원문과 직접 비교해 주세요.</p>

        <div className="chip-group" role="group" aria-label="받는 사람">
          <span className="small muted">받는 사람</span>
          {others.map((m) => {
            const sel = !draft.toTeam && draft.recipientNickname === m.name;
            return <button key={m.userId} type="button" className={`chip chip-sm ${sel ? "is-on" : ""}`} aria-pressed={sel} disabled={busy} onClick={() => patch({ recipient: { type: "member", memberId: m.userId } }, "받는 사람을 바꿨어요.")}>{m.name ?? "닉네임 없음"}</button>;
          })}
          <button type="button" className={`chip chip-sm ${draft.toTeam ? "is-on" : ""}`} aria-pressed={draft.toTeam} disabled={busy} onClick={() => patch({ recipient: { type: "team" } }, "팀 전체로 바꿨어요.")}>팀 전체</button>
        </div>
        <label className="checkbox small">
          <input type="checkbox" checked={draft.anonymous} disabled={busy} onChange={(e) => patch({ anonymous: e.target.checked }, e.target.checked ? "익명으로 바꿨어요. 짐작할 수 있는 표현이 없는지 [다시 다듬기]로 확인해 보세요." : "실명으로 바꿨어요.")} />
          익명
        </label>

        {msg && <p className="small" role="status">{msg}</p>}
        {!confirm ? (
          <div className="btn-row">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={resoften}>{busy ? "다듬는 중…" : "다시 다듬기"}</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || edited || !softened.trim()} onClick={() => setConfirm(true)}>보내기</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={hold}>보내지 않기</button>
          </div>
        ) : (
          <div className="letter-confirm" role="group" aria-label="보내기 확인">
            <p><strong>{recipientLabel}</strong>에게 {draft.anonymous ? "익명으로" : "내 닉네임으로"} 이 순화본을 보낼까요?</p>
            <p className="small muted">보내면 되돌릴 수 없어요. 받는 사람이 읽었는지는 기록하지도 보여 주지도 않아요.</p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={send}>네, 보내기</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirm(false)}>취소</button>
            </div>
          </div>
        )}
        {edited && <p className="small muted">고친 내용을 먼저 저장해야 보낼 수 있어요.</p>}
      </div>
    </li>
  );
}

function recipientFromBody(r: Recipient, members: BoardMember[]): Partial<LetterDraft> {
  if (!r || r.type === "team") return { toTeam: true, recipientNickname: null };
  return { toTeam: false, recipientNickname: members.find((m) => m.userId === r.memberId)?.name ?? null };
}

// 털어놓기 → 초안 만들기(실제: 편지 API, 예시: 저장해 둔 결과). 실패하면 이유만(예시를 꾸며내지 않음)
export async function makeDraft(o: { demo: boolean; teamId: string; text: string; recipient: Exclude<Recipient, null>; anonymous: boolean; members: BoardMember[] }): Promise<{ draft: LetterDraft | null; error: string | null }> {
  if (o.demo) {
    // 예시 화면은 AI를 부르지 않으므로 입력과 상관없이 저장해 둔 예시 문장의 결과를 보여 준다(원문도 예시 문장)
    return { draft: { ...DEMO_LETTER, id: `demo-${Date.now()}`, anonymous: o.anonymous, ...recipientFromBody(o.recipient, o.members) }, error: null };
  }
  const r = await api<LetterDraft>("/api/letters/draft", json("POST", { teamId: o.teamId, text: o.text, recipient: o.recipient, anonymous: o.anonymous }));
  return r.http === 201 && r.body.data ? { draft: r.body.data, error: null } : { draft: null, error: r.body.message };
}

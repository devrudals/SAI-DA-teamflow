"use client";

// 반영 대기 확인 카드(B안 통합 P8, CLAUDE.md 3차 결정): 새 업무·결정·미결정·쟁점 후보와 기존 업무 변경 제안을 사이다 대화 안에서 승인한다.
// 후보마다 한 줄 요약, [근거 보기] 원문, 가장 비슷한 기존 업무와 유사도. 비슷한 업무가 있으면 그 업무를 수정 대상으로 미리 골라 두고
// 바뀐 칸(담당자·마감·제목·수행 조건)만 기본으로 체크한다. 버튼: [반영] [고쳐서 반영] [새 업무로] [무시], 겹침·빈칸 없는 것은 [한 번에 반영].
// 결정할 수 없는 사람(팀장도 담당자도 아님)에게는 버튼을 막고 이유를 보여 준다. 숫자·내용은 서버가 준 것만(지어내지 않음).
import { useCallback, useEffect, useState } from "react";
import { ClipboardCheck, GitCompareArrows, ListChecks } from "lucide-react";
import { api, json } from "@/lib/client/teams";
import { formatDate, formatDateTime } from "@/lib/format";
import type { BoardMember } from "@/lib/model/board";

export type Ev = { id: string; sentAt: string; sender: string; text: string };
export type Match = { taskId: string; title: string; requirements: string | null; assigneeId: string | null; assigneeName: string | null; due: string | null; status: string | null; score: number; possibleDuplicate: boolean; reasons: string[] };
export type Cmp = { type: "new_candidate" | "possible_duplicate"; bestMatch: Match | null; changes: Record<"assignee" | "due" | "title" | "requirements", { changed: boolean; from: string | null; to: string | null }> | null };
export type Ex = { id: string; kind: "task" | "decision" | "undecided" | "issue"; content: Record<string, unknown>; evidence: Ev[]; canDecide: boolean; quick: boolean };
type Change = { from?: unknown; to?: unknown; toUserId?: string | null };
export type Pr = { id: string; taskId: string; taskTitle: string; current: { assigneeUserId: string | null; assigneeName: string | null; due: string | null; status: string; requirements: string | null }; after: Record<string, Change>; reason: string | null; evidence: Ev[]; canDecide: boolean; quick: boolean };
type Field = "title" | "assignee" | "due" | "requirements";

const KIND: Record<Ex["kind"], string> = { task: "새 업무", decision: "결정", undecided: "미결정", issue: "쟁점" };
const FIELD: Record<Field, string> = { assignee: "담당자", due: "마감", title: "제목", requirements: "수행 조건" };
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : "정보 없음");
const NO_RIGHT = "팀장이나 그 업무의 담당자가 반영할 수 있어요.";
const KIND_ORDER: Record<Ex["kind"], number> = { task: 0, decision: 1, undecided: 2, issue: 3 };

export function ReviewCards({ teamId, members, refreshKey, onChanged, onSaid, demo }: {
  teamId: string;
  members: BoardMember[];
  refreshKey: unknown; // 팀 현황이 바뀌면 다시 불러온다
  onChanged: () => Promise<void>;
  onSaid: (text: string, error?: boolean) => void;
  demo?: {
    extractions: Ex[];
    proposals: Pr[];
    onDecide: (kind: "e" | "p", id: string, body: Record<string, unknown>) => void;
    onApproveQuick: () => void;
  };
}) {
  const [exState, setEx] = useState<Ex[]>([]);
  const [prState, setPr] = useState<Pr[]>([]);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);

  const load = useCallback(async () => {
    if (demo) return;
    const r = await api<{ extractions: Ex[]; proposals: Pr[] }>(`/api/teams/${teamId}/extractions`);
    if (!r.body.data) return;
    setEx([...r.body.data.extractions].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]));
    setPr(r.body.data.proposals);
  }, [demo, teamId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 서버에서 대기 목록을 읽어 와 보여 줌
  useEffect(() => { void load(); }, [load, refreshKey]);

  const ex = demo ? [...demo.extractions].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) : exState;
  const pr = demo ? demo.proposals : prState;
  const total = ex.length + pr.length;
  if (!total) return null;
  const quick = [...ex.filter((e) => e.quick && e.canDecide).map((e) => ({ t: "e" as const, id: e.id })), ...pr.filter((p) => p.quick && p.canDecide).map((p) => ({ t: "p" as const, id: p.id }))];

  async function decide(path: string, body: unknown) {
    if (demo) {
      const isProp = path.startsWith("/api/proposals/");
      const id = path.split("/")[3] ?? "";
      demo.onDecide(isProp ? "p" : "e", id, (body ?? {}) as Record<string, unknown>);
      return true;
    }
    setBusy(true);
    const r = await api<{ status: string }>(path, json("POST", body));
    setBusy(false);
    onSaid(r.body.message, r.http !== 200);
    if (r.http === 200) { await load(); await onChanged(); }
    return r.http === 200;
  }
  async function approveQuick() {
    if (demo) { demo.onApproveQuick(); return; }
    setBusy(true);
    const r = await api<{ approved: number; skipped: unknown[] }>(`/api/teams/${teamId}/extractions/approve`,
      json("POST", { extractions: quick.filter((q) => q.t === "e").map((q) => q.id), proposals: quick.filter((q) => q.t === "p").map((q) => q.id) }));
    setBusy(false);
    onSaid(r.body.message, r.http !== 200);
    await load();
    await onChanged();
  }

  const shown = all ? { ex, pr } : { ex: ex.slice(0, 5), pr: pr.slice(0, Math.max(0, 5 - ex.length)) };
  return (
    <>
      <li className="chat-card review-head" id="review">
        <span className="sr-only">사이다:</span>
        <span className="chat-card-icon" aria-hidden="true"><ListChecks /></span>
        <div className="chat-card-body">
          <p className="chat-card-title">반영 대기 <span className="num">{total}</span>개</p>
          <p className="chat-card-line">새 업무·결정·담당자·마감·완료는 확인한 뒤에 팀 현황에 들어가요. 주제와 논의 흐름은 이미 정리해 뒀어요.</p>
          {quick.length > 0 && (
            <div className="btn-row">
              <button type="button" className="btn btn-primary btn-sm" data-demo-target="review-quick" disabled={busy} onClick={approveQuick}>한 번에 반영 <span className="num">({quick.length}개)</span></button>
              <span className="small muted">겹치는 업무나 빈칸이 없는 후보만이에요.</span>
            </div>
          )}
        </div>
      </li>
      {shown.ex.map((e) => (e.kind === "task"
        ? <TaskCard key={e.id} e={e} members={members} busy={busy} decide={decide} />
        : <DecisionCard key={e.id} e={e} busy={busy} decide={decide} />))}
      {shown.pr.map((p) => <ProposalCard key={p.id} p={p} members={members} busy={busy} decide={decide} />)}
      {!all && total > 5 && (
        <li className="chat-msg chat-saida"><button type="button" className="chip chip-sm" onClick={() => setAll(true)}>나머지 {total - 5}개 더 보기</button></li>
      )}
    </>
  );
}

function Evidence({ list }: { list: Ev[] }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <div className="review-evbox">
      <button type="button" className="chip chip-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "근거 닫기" : `근거 보기 (${list.length})`}</button>
      {open && (
        <ul className="review-ev">
          {list.map((m) => <li key={m.id}><span className="small muted"><strong>{m.sender}</strong> <time className="num">{formatDateTime(m.sentAt)}</time></span><span className="review-ev-text">{m.text}</span></li>)}
        </ul>
      )}
    </div>
  );
}

type Decide = (path: string, body: unknown) => Promise<boolean>;

// 업무 칸 고치기(담당자·마감·제목·수행 조건). 빈 값은 '정보 없음'으로 둔다
function EditFields({ v, set, members }: { v: Record<Field, string>; set: (f: Field, x: string) => void; members: BoardMember[] }) {
  return (
    <div className="review-edit">
      <label className="field"><span className="field-label">제목</span><input value={v.title} maxLength={100} onChange={(e) => set("title", e.target.value)} /></label>
      <label className="field"><span className="field-label">담당자</span>
        <select value={v.assignee} onChange={(e) => set("assignee", e.target.value)}>
          <option value="">확인 필요(비워 둠)</option>
          {members.map((m) => <option key={m.userId} value={m.userId}>{m.name ?? "닉네임 없음"}{m.isMe ? " (나)" : ""}</option>)}
        </select>
      </label>
      <label className="field"><span className="field-label">마감</span><input type="date" value={v.due} onChange={(e) => set("due", e.target.value)} /></label>
      <label className="field"><span className="field-label">수행 조건</span><textarea rows={2} maxLength={2000} value={v.requirements} onChange={(e) => set("requirements", e.target.value)} /></label>
    </div>
  );
}

function TaskCard({ e, members, busy, decide }: { e: Ex; members: BoardMember[]; busy: boolean; decide: Decide }) {
  const c = e.content;
  const cmp = c.compare as Cmp | undefined;
  const best = cmp?.type === "possible_duplicate" ? cmp.bestMatch : null;
  // 기본 체크는 바뀐 담당자·마감·수행 조건만. 제목은 바뀌었어도 체크하지 않는다(비슷하지만 다른 일에 [반영]하면 기존 업무 제목이 바뀌므로, 필요하면 직접 체크)
  const changed = (["assignee", "due", "requirements"] as Field[]).filter((f) => cmp?.changes?.[f]?.changed);
  const done = c.status === "done";
  const [fields, setFields] = useState<Set<Field>>(new Set(changed));
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState<Record<Field, string>>({ title: String(c.title ?? ""), assignee: (c.assigneeUserId as string | null) ?? "", due: (c.due as string | null) ?? "", requirements: (c.requirements as string | null) ?? "" });
  const who = c.assigneeUserId ? members.find((m) => m.userId === c.assigneeUserId)?.name ?? String(c.assigneeName ?? "팀원") : c.assigneeName ? `${c.assigneeName}(팀원과 연결 안 됨)` : "확인 필요";
  const blanks = [!c.assigneeUserId && "담당자", !c.due && "마감", c.doneVague && "끝났는지"].filter(Boolean);
  const target = best ? { mode: "merge", taskId: best.taskId, fields: [...fields, ...(done ? ["status"] : [])] } : { mode: "new" };
  const path = `/api/extractions/${e.id}/decide`;
  const edited = () => ({ title: v.title.trim(), assigneeUserId: v.assignee || null, due: v.due || null, requirements: v.requirements.trim() || null });
  // 고쳐서 기존 업무에 합칠 때: 값을 넣었고 그 업무와 다른 칸만 반영
  const editTarget = () => {
    if (!best) return { mode: "new" };
    const cur: Record<Field, string> = { title: best.title, assignee: best.assigneeId ?? "", due: best.due ?? "", requirements: best.requirements ?? "" };
    const fs = (Object.keys(FIELD) as Field[]).filter((f) => v[f].trim() && v[f].trim() !== cur[f]);
    return { mode: "merge", taskId: best.taskId, fields: [...fs, ...(done ? ["status"] : [])] };
  };
  const toggle = (f: Field) => setFields((s) => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; });
  return (
    <li className="chat-card review-card">
      <span className="sr-only">사이다 확인 요청:</span>
      <span className="chat-card-icon" aria-hidden="true"><ClipboardCheck /></span>
      <div className="chat-card-body">
        <p className="chat-card-title">{KIND.task}: {String(c.title)}</p>
        <p className="chat-card-line">담당 {who}, 마감 {day(c.due)}{done ? ", 끝난 일로 보여요" : ""}</p>
        {typeof c.requirements === "string" && c.requirements && <p className="chat-card-line">수행 조건: {c.requirements}</p>}
        {blanks.length > 0 && <p className="small muted">빈칸: {blanks.join(", ")}. 반영하면 {"'확인 필요'"}로 남아요.</p>}
        {best ? (
          <div className="review-match" data-demo-target="review-match">
            <p className="small"><GitCompareArrows aria-hidden="true" className="inline-icon" /> 가장 비슷한 업무 <strong>{best.title}</strong> <span className="num">유사도 {best.score.toFixed(2)}</span> 겹칠 수 있어요. 이 업무에 반영할 칸을 골라 주세요.</p>
            <div className="chip-group" role="group" aria-label="반영할 칸">
              {(Object.keys(FIELD) as Field[]).map((f) => {
                const ch = cmp?.changes?.[f];
                const can = !!ch?.to;
                return (
                  <label key={f} className={`chip chip-sm ${fields.has(f) ? "is-on" : ""}`}>
                    <input type="checkbox" disabled={!can} checked={fields.has(f)} onChange={() => toggle(f)} />
                    {FIELD[f]}{can && ch!.changed ? <span className="small"> {f === "due" ? `${day(ch!.from)} → ${day(ch!.to)}` : f === "assignee" ? `${ch!.from ?? "없음"} → ${ch!.to}` : "바뀜"}</span> : can ? <span className="small muted"> 같음</span> : null}
                  </label>
                );
              })}
            </div>
          </div>
        ) : cmp?.bestMatch ? <p className="small muted">가장 비슷한 업무 {cmp.bestMatch.title} <span className="num">유사도 {cmp.bestMatch.score.toFixed(2)}</span>, 겹치지 않아 새 업무로 보여요.</p> : null}
        {editing && <EditFields v={v} set={(f, x) => setV((o) => ({ ...o, [f]: x }))} members={members} />}
        <div className="chip-group review-actions">
          {editing ? (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !e.canDecide || !v.title.trim()} onClick={() => decide(path, { decision: "edit", edited: edited(), target: editTarget() })}>고친 대로 반영</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>취소</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" data-demo-target="review-approve" disabled={busy || !e.canDecide} onClick={() => decide(path, { decision: "approve", target })}>반영</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !e.canDecide} onClick={() => setEditing(true)}>고쳐서 반영</button>
              {best && <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(path, { decision: "approve", target: { mode: "new" } })}>새 업무로</button>}
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(path, { decision: "reject" })}>무시</button>
            </>
          )}
        </div>
        <Evidence list={e.evidence} />
        {!e.canDecide && <p className="small muted">{NO_RIGHT}</p>}
      </div>
    </li>
  );
}

function DecisionCard({ e, busy, decide }: { e: Ex; busy: boolean; decide: Decide }) {
  const text = String(e.content.content ?? e.content.summary ?? "");
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(text);
  const path = `/api/extractions/${e.id}/decide`;
  return (
    <li className="chat-card review-card">
      <span className="sr-only">사이다 확인 요청:</span>
      <span className="chat-card-icon" aria-hidden="true"><ClipboardCheck /></span>
      <div className="chat-card-body">
        <p className="chat-card-title">{KIND[e.kind]}: {text}</p>
        {e.content.supersedesId ? <p className="chat-card-line">예전 결정을 바꾸는 내용이에요. 반영하면 팀원에게 확인 요청이 가요.</p> : null}
        {editing && <label className="field review-edit"><span className="field-label">내용</span><textarea rows={2} maxLength={500} value={v} onChange={(x) => setV(x.target.value)} /></label>}
        <div className="chip-group review-actions">
          {editing ? (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !e.canDecide || !v.trim()} onClick={() => decide(path, { decision: "edit", edited: { content: v.trim() } })}>고친 대로 반영</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>취소</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(path, { decision: "approve" })}>반영</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !e.canDecide} onClick={() => setEditing(true)}>고쳐서 반영</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !e.canDecide} onClick={() => decide(path, { decision: "reject" })}>무시</button>
            </>
          )}
        </div>
        <Evidence list={e.evidence} />
        {!e.canDecide && <p className="small muted">결정·미결정은 팀장이 반영할 수 있어요.</p>}
      </div>
    </li>
  );
}

function ProposalCard({ p, members, busy, decide }: { p: Pr; members: BoardMember[]; busy: boolean; decide: Decide }) {
  const a = p.after;
  const name = (id: string | null | undefined) => (id ? members.find((m) => m.userId === id)?.name ?? "팀원" : null);
  const lines = [
    a.assignee && `담당자 ${p.current.assigneeName ?? "없음"} → ${name(a.assignee.toUserId) ?? `${String(a.assignee.to ?? "")}(팀원과 연결 안 됨)`}`,
    a.due && `마감 ${day(p.current.due)} → ${day(a.due.to)}`,
    a.title && `제목 → ${String(a.title.to)}`,
    a.requirements && `수행 조건 → ${String(a.requirements.to)}`,
    a.status && (a.status.to === "done" ? "끝남(해결)으로" : `상태 → ${String(a.status.to)}`),
  ].filter(Boolean) as string[];
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState<Record<Field, string>>({ title: String(a.title?.to ?? ""), assignee: (a.assignee?.toUserId as string | null) ?? "", due: String(a.due?.to ?? ""), requirements: String(a.requirements?.to ?? "") });
  const path = `/api/proposals/${p.id}/decide`;
  // 고친 칸 중 제안에 있던 칸·값을 넣은 칸만 보낸다(빈 제목은 보내지 않음)
  const edited = () => {
    const o: Record<string, string | null> = {};
    if (a.assignee || v.assignee) o.assigneeUserId = v.assignee || null;
    if (a.due || v.due) o.due = v.due || null;
    if (v.title.trim() && v.title.trim() !== p.taskTitle) o.title = v.title.trim();
    if (a.requirements || v.requirements.trim()) o.requirements = v.requirements.trim() || null;
    return o;
  };
  return (
    <li className="chat-card review-card">
      <span className="sr-only">사이다 확인 요청:</span>
      <span className="chat-card-icon" aria-hidden="true"><GitCompareArrows /></span>
      <div className="chat-card-body">
        <p className="chat-card-title">바뀐 업무: {p.taskTitle}</p>
        {lines.map((l) => <p key={l} className="chat-card-line">{l}</p>)}
        {p.reason && <p className="small muted">{p.reason}</p>}
        {editing && <EditFields v={{ ...v, title: v.title || p.taskTitle }} set={(f, x) => setV((o) => ({ ...o, [f]: x }))} members={members} />}
        <div className="chip-group review-actions">
          {editing ? (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !p.canDecide} onClick={() => decide(path, { decision: "edit", edited: edited() })}>고친 대로 반영</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>취소</button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || !p.canDecide} onClick={() => decide(path, { decision: "approve" })}>반영</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !p.canDecide} onClick={() => setEditing(true)}>고쳐서 반영</button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !p.canDecide} onClick={() => decide(path, { decision: "reject" })}>무시</button>
            </>
          )}
        </div>
        <Evidence list={p.evidence} />
        {!p.canDecide && <p className="small muted">{NO_RIGHT}</p>}
      </div>
    </li>
  );
}

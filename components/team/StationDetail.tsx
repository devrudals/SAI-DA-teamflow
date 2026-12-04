"use client";

// 역 상세(설계 §6.1): 근거 대화·자료, 'AI 정리' 표시, 고치기·되돌리기, 바뀐 결정 [확인했어요](§6.7), 주제 이름 고치기·합치기(§10.1).
// P9: 업무면 수행 조건, 결과물 제출 상태 배지, 제출 링크 입력(담당자·팀장만), 제출 이력(팀원 모두). 제출해도 진행 상태는 그대로.
// 네이티브 <dialog>(showModal)라 초점이 안에 갇히고 Esc로 닫히며, 닫으면 연 버튼으로 초점이 돌아간다.
// 흐림 레이어를 늘리지 않으려고 불투명에 가까운 유리만 쓴다.
import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Badge, Meta, Missing, StatusBadge } from "@/components/ui";
import { api, json } from "@/lib/client/teams";
import { SUBMISSION_LABEL, checkLink, lateText, type SubmissionState } from "@/lib/model/submission";
import { formatDate, formatDateTime } from "@/lib/format";
import { isAiSummary, type Board, type DecisionAck, type Provenance } from "@/lib/model/board";
import { STATION_GLYPH, STATION_LABEL, dday, type MetroLine, type Station } from "@/lib/model/metro";
import { stationItem } from "@/lib/model/team-view";
import type { Resource } from "@/lib/model/board";

export type Sub = { id: string; url: string; submittedAt: string; lateMinutes: number; submittedBy: { userId: string; name: string } | null };

export type BoardActions = {
  demo: boolean;
  demoSubmissions?: Record<string, Sub[]>;
  demoFlow?: { link: string; submit: () => void }; // /demo 따라 보는 시연(P13): 제출 칸 글과 [제출]을 단계 상태로
  edit: (body: Record<string, unknown>) => Promise<string | null>; // 실패하면 이유
  revert: (entity: string, id: string) => Promise<string | null>;
  changeDecision: (decisionId: string, content: string) => Promise<string | null>;
  ack: (decisionId: string, on: boolean) => Promise<string | null>;
  refresh?: () => Promise<void>; // 결과물을 낸 뒤 팀 현황 다시 읽기
};

export function StationDetail({ station, line, board, today, resources, ack, actions, onClose }: {
  station: Station | null;
  line: MetroLine | null;
  board: Board;
  today: string;
  resources: { r: Resource; near: boolean }[];
  ack?: DecisionAck;
  actions: BoardActions;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<"view" | "edit" | "change" | "topic">("view");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<{ entity: string; id: string } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (station && !d.open) d.showModal();
    if (!station && d.open) d.close();
  }, [station]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 다른 역을 열면 처음 모습으로
    setMode("view"); setMsg(""); setUndo(null);
  }, [station?.id]);

  // 고친 직후에는 [방금 한 일 되돌리기]를 준다(주제를 합치면 이 주제 줄이 사라지므로 여기서 바로 되돌릴 수 있게)
  const run = async (p: Promise<string | null>, ok: string, then?: { entity: string; id: string }) => {
    setBusy(true);
    const err = await p;
    setBusy(false);
    setMsg(err ?? ok);
    setUndo(err ? null : then ?? null);
    if (!err) setMode("view");
  };

  const s = station;
  const { task, decision, note } = s ? stationItem(board, s) : { task: null, decision: null, note: null };
  const before = decision?.supersedesId ? board.decisions.find((d) => d.id === decision.supersedesId) : null;
  const after = decision ? board.decisions.find((d) => d.supersedesId === decision.id) : null;
  const prov: Provenance | null = task ?? decision ?? (s ? s.prov : null);
  const canRevert = !!prov && (!!prov.uploadId || !!prov.editedBy);
  const entity = s?.ref.entity ?? "task";

  return (
    <dialog ref={ref} className="station-dialog" aria-labelledby="station-title" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      {s && (
        <div className="station-body">
          <header className="station-head">
            <span className={`station-glyph k-${s.kind}`} aria-hidden="true">{STATION_GLYPH[s.kind]}</span>
            <div className="station-headtext">
              <p className="station-kind"><Meta items={[STATION_LABEL[s.kind], line?.title, formatDate(s.day)]} /></p>
              <h2 id="station-title" className="station-title">{s.label}</h2>
            </div>
            <button type="button" className="pill-icon-btn" data-demo-target="station-close" onClick={() => ref.current?.close()}><X aria-hidden="true" /><span className="sr-only">닫기</span></button>
          </header>

          {task && (
            <dl className="station-facts">
              <div><dt>담당</dt><dd>{task.assignee ? task.assignee.name : task.assigneeAlias ? <>{task.assigneeAlias} <span className="pill-unlinked">팀원과 연결 안 됨</span></> : <Missing kind="check" />}{task.assignedBy && <span className="muted small"> {task.assignedBy.name} 님이 정함</span>}</dd></div>
              <div><dt>마감</dt><dd>{task.due ? <>{formatDate(task.due)} <span className="num">({dday(task.due, today)})</span>{task.dueComputed && <span className="muted small"> 상대 날짜로 계산</span>}</> : <Missing kind="check" />}</dd></div>
              <div><dt>상태</dt><dd><StatusBadge status={task.status} /></dd></div>
              <div><dt>수행 조건</dt><dd style={{ whiteSpace: "pre-wrap" }}>{task.requirements || <Missing kind="none" />}</dd></div>
              <div><dt>제출</dt><dd><SubmissionBadge state={task.submission?.state ?? "not_submitted"} /></dd></div>
            </dl>
          )}
          {task && <SubmissionBlock key={task.id} board={board} task={task} actions={actions} />}
          {before && <p className="station-note">바뀌기 전: {before.content}</p>}
          {after && <p className="station-note">이 결정은 나중에 바뀌었어요: {after.content}</p>}
          {decision?.supersedesId && ack && <AckBlock ack={ack} decisionId={decision.id} actions={actions} />}

          <p className="station-prov small">
            {prov && isAiSummary(prov) ? <><span className="ai-mark">AI 정리</span> 대화를 근거로 사이다가 정리했어요. 틀리면 고치거나 되돌릴 수 있어요.</>
              : prov?.editedBy ? <>{prov.editedBy.name} 님이 고침{prov.editedAt && <span className="muted"> {formatDateTime(prov.editedAt)}</span>}</>
              : prov?.approvedBy ? <>대화를 근거로 사이다가 정리했고, {prov.approvedBy.name} 님이 확인해 반영했어요.</>
              : "사람이 정리한 항목이에요."}
          </p>

          <section aria-labelledby="st-ev">
            <h3 id="st-ev" className="station-h">근거 대화 <span className="muted small">{s.evidence.length}개</span></h3>
            {s.evidence.length ? (
              <ul className="evidence-list">
                {s.evidence.map((e) => (
                  <li key={e.messageId}><p className="evidence-text">&ldquo;{e.text}&rdquo;</p><p className="evidence-meta"><Meta items={[e.sender, formatDateTime(e.sentAt)]} /></p></li>
                ))}
              </ul>
            ) : <p className="small muted">근거 메시지 정보 없음</p>}
          </section>

          {resources.length > 0 && (
            <section aria-labelledby="st-res">
              <h3 id="st-res" className="station-h">자료 <span className="muted small">{resources.length}개</span></h3>
              <ResourceList items={resources.map((x) => x.r)} near={new Set(resources.filter((x) => x.near).map((x) => x.r.id))} />
            </section>
          )}

          {msg && <p className="small station-msg" role="status">{msg}</p>}
          {undo && !actions.demo && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(actions.revert(undo.entity, undo.id), "되돌렸어요.")}>방금 한 일 되돌리기</button>
          )}

          {mode === "view" && (
            <div className="btn-row station-actions">
              {s.ref.entity !== "topic" && <button type="button" className="btn btn-secondary btn-sm" disabled={actions.demo} onClick={() => setMode("edit")}>고치기</button>}
              {decision?.kind === "decided" && !after && <button type="button" className="btn btn-ghost btn-sm" disabled={actions.demo} onClick={() => setMode("change")}>결정이 바뀌었어요</button>}
              {canRevert && <button type="button" className="btn btn-ghost btn-sm" disabled={actions.demo || busy} onClick={() => run(actions.revert(entity, s.ref.id), "되돌렸어요. 다시 되돌릴 수도 있어요.")}>되돌리기</button>}
              {line?.topicId && <button type="button" className="btn btn-ghost btn-sm" disabled={actions.demo} onClick={() => setMode("topic")}>주제 고치기·합치기</button>}
            </div>
          )}
          {actions.demo && <p className="small muted" id="demo-lock-note">예시 화면에서는 고치거나 되돌리지 않아요.</p>}

          {mode === "edit" && (task || decision || note || s.ref.entity === "topic") && (
            <EditForm key={s.id} board={board} task={task} decision={decision} note={note} station={s} busy={busy}
              onCancel={() => setMode("view")} onSubmit={(body) => run(actions.edit(body), "고쳤어요. 되돌릴 수 있어요.", { entity: String(body.entity), id: String(body.id) })} />
          )}
          {mode === "change" && decision && (
            <ChangeForm busy={busy} onCancel={() => setMode("view")} onSubmit={(c) => run(actions.changeDecision(decision.id, c), "바뀐 결정을 기록했어요. 팀원들에게 확인을 부탁했어요.")} />
          )}
          {mode === "topic" && line?.topicId && (
            <TopicForm board={board} topicId={line.topicId} title={line.title} busy={busy} onCancel={() => setMode("view")}
              onSubmit={(body, ok) => run(actions.edit(body), ok, { entity: "topic", id: line.topicId! })} />
          )}
        </div>
      )}
    </dialog>
  );
}

export function AckBlock({ ack, decisionId, actions }: { ack: DecisionAck; decisionId: string; actions: BoardActions }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="ack-block">
      <p><strong className="num">{ack.total}명 중 {ack.acked}명</strong> 확인했어요.</p>
      <p className="small muted">확인은 동의가 아니에요. 누가 확인했는지는 보이지 않아요.</p>
      <button type="button" className={`btn btn-sm ${ack.mine ? "btn-ghost" : "btn-primary"}`} data-demo-target="ack-btn" aria-pressed={ack.mine} disabled={busy}
        onClick={async () => { setBusy(true); const e = await actions.ack(decisionId, !ack.mine); setErr(e ?? ""); setBusy(false); }}>
        {ack.mine ? "확인했어요 (취소하기)" : "확인했어요"}
      </button>
      {err && <p className="small give-msg is-warn" role="alert">{err}</p>}
    </div>
  );
}

export function ResourceList({ items, near }: { items: Resource[]; near?: Set<string> }) {
  return (
    <ul className="res-list">
      {items.map((r) => (
        <li key={r.id} className="res-row">
          <span className={`res-kind is-${r.kind}`}>{r.kind === "link" ? "링크" : "파일"}</span>
          <span className="res-main">
            {r.url ? <a className="link res-label" href={r.url} target="_blank" rel="noopener noreferrer nofollow">{r.label}<span className="sr-only"> (새 창)</span></a> : <span className="res-label">{r.label}</span>}
            <span className="small muted"><Meta items={[r.sender, formatDateTime(r.sentAt), near?.has(r.id) && "가까운 대화에서"]} /></span>
          </span>
        </li>
      ))}
    </ul>
  );
}

const STATUS_OPTS = [["planned", "예정"], ["in_progress", "진행 중"], ["done", "완료"], ["needs_check", "확인 필요"]] as const;

function TopicSelect({ board, value, onChange, id }: { board: Board; value: string; onChange: (v: string) => void; id: string }) {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-label">주제</span>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">주제 없이</option>
        {board.topics.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
      </select>
    </label>
  );
}

function EditForm({ board, task, decision, note, station, busy, onCancel, onSubmit }: {
  board: Board; task: Board["tasks"][number] | null; decision: Board["decisions"][number] | null; note: { id: string; content: string; topicId: string } | null;
  station: Station; busy: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>) => void;
}) {
  const [title, setTitle] = useState(task?.title ?? decision?.content ?? note?.content ?? station.label);
  const [assignee, setAssignee] = useState(task?.assignee?.userId ?? "");
  const [due, setDue] = useState(task?.due ?? "");
  const [req, setReq] = useState(task?.requirements ?? "");
  const [status, setStatus] = useState<string>(task?.status ?? "planned");
  const [kind, setKind] = useState<string>(decision?.kind ?? "decided");
  const [topic, setTopic] = useState(task?.topicId ?? decision?.topicId ?? note?.topicId ?? "");
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (task) {
      const set: Record<string, unknown> = {};
      if (title.trim() !== task.title) set.title = title.trim();
      if (assignee !== (task.assignee?.userId ?? "")) set.assigneeUserId = assignee || null;
      if (due !== (task.due ?? "")) set.due = due || null;
      if (status !== task.status) set.status = status;
      if (topic !== (task.topicId ?? "")) set.topicId = topic || null;
      if (req.trim() !== (task.requirements ?? "")) set.requirements = req.trim() || null;
      onSubmit({ entity: "task", id: task.id, set });
    } else if (decision) {
      // 서버는 결정·논의를 한 번에 한 칸씩 고친다 → 바뀐 칸 하나만(여러 칸이면 내용부터)
      const set: Record<string, unknown> = {};
      if (title.trim() !== decision.content) set.content = title.trim();
      else if (kind !== decision.kind) set.kind = kind;
      else if (topic !== (decision.topicId ?? "")) set.topicId = topic || null;
      onSubmit({ entity: "decision", id: decision.id, set });
    } else if (note) {
      const set: Record<string, unknown> = {};
      if (title.trim() !== note.content) set.content = title.trim();
      else if (topic !== (note.topicId ?? "")) set.topicId = topic || null;
      onSubmit({ entity: "topic_note", id: note.id, set });
    }
  }
  const p = `ed-${station.id.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <form className="form station-form" onSubmit={submit}>
      <label className="field" htmlFor={`${p}-t`}>
        <span className="field-label">{task ? "할 일" : decision ? "내용" : "논의 내용"}</span>
        {task ? <input id={`${p}-t`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} required />
          : <textarea id={`${p}-t`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} rows={2} required />}
      </label>
      {task && (
        <>
          <label className="field" htmlFor={`${p}-a`}>
            <span className="field-label">담당</span>
            <select id={`${p}-a`} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">담당 확인 필요</option>
              {board.members.map((m) => <option key={m.userId} value={m.userId}>{m.name ?? "닉네임 없음"}{m.isMe ? " (나)" : ""}</option>)}
            </select>
          </label>
          <label className="field" htmlFor={`${p}-d`}><span className="field-label">마감</span><input id={`${p}-d`} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <label className="field" htmlFor={`${p}-r`}>
            <span className="field-label">수행 조건</span>
            <textarea id={`${p}-r`} rows={2} maxLength={2000} value={req} placeholder="예: 표 2개 이상, A4 2쪽" onChange={(e) => setReq(e.target.value)} />
          </label>
          <label className="field" htmlFor={`${p}-s`}>
            <span className="field-label">상태</span>
            <select id={`${p}-s`} value={status} onChange={(e) => setStatus(e.target.value)}>{STATUS_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <p className="field-help">다른 사람이 맡은 일의 담당·마감·상태는 그 사람이나 팀장만 바꿀 수 있어요. 다른 사람을 담당으로 정하면 그 사람에게만 알림이 가요.</p>
        </>
      )}
      {decision && (
        <label className="field" htmlFor={`${p}-k`}>
          <span className="field-label">종류</span>
          <select id={`${p}-k`} value={kind} onChange={(e) => setKind(e.target.value)}><option value="decided">결정</option><option value="undecided">쟁점(아직 안 정함)</option></select>
        </label>
      )}
      <TopicSelect board={board} value={topic} onChange={setTopic} id={`${p}-p`} />
      {!task && <p className="field-help">한 번에 한 칸씩 고쳐요. 내용과 종류를 둘 다 바꾸려면 두 번 저장해 주세요.</p>}
      <div className="btn-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>저장</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

function ChangeForm({ busy, onCancel, onSubmit }: { busy: boolean; onCancel: () => void; onSubmit: (content: string) => void }) {
  const [c, setC] = useState("");
  return (
    <form className="form station-form" onSubmit={(e) => { e.preventDefault(); if (c.trim()) onSubmit(c.trim()); }}>
      <label className="field" htmlFor="chg-c">
        <span className="field-label">바뀐 결정</span>
        <textarea id="chg-c" value={c} onChange={(e) => setC(e.target.value)} maxLength={300} rows={2} required placeholder="예: 정기 회의를 목요일 저녁 8시로 옮김" />
      </label>
      <p className="field-help">바뀌기 전 결정은 그대로 남고 노선도에 ◇로 이어져요. 다른 팀원에게 [확인했어요] 요청이 가요(본인만 봐요).</p>
      <div className="btn-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !c.trim()}>기록하기</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

function TopicForm({ board, topicId, title, busy, onCancel, onSubmit }: { board: Board; topicId: string; title: string; busy: boolean; onCancel: () => void; onSubmit: (body: Record<string, unknown>, ok: string) => void }) {
  const [t, setT] = useState(title);
  const [into, setInto] = useState("");
  const others = board.topics.filter((p) => p.id !== topicId);
  return (
    <div className="station-form">
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (t.trim() && t.trim() !== title) onSubmit({ entity: "topic", id: topicId, set: { title: t.trim() } }, "주제 이름을 고쳤어요."); }}>
        <label className="field" htmlFor="tp-t"><span className="field-label">주제 이름</span><input id="tp-t" value={t} onChange={(e) => setT(e.target.value)} maxLength={80} required /></label>
        <div className="btn-row"><button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !t.trim() || t.trim() === title}>이름 저장</button></div>
      </form>
      {others.length > 0 && (
        <form className="form" onSubmit={(e) => { e.preventDefault(); if (into) onSubmit({ entity: "topic", id: topicId, set: { mergeInto: into } }, "주제를 합쳤어요. 되돌릴 수 있어요."); }}>
          <label className="field" htmlFor="tp-m">
            <span className="field-label">이 주제를 다른 주제에 합치기</span>
            <select id="tp-m" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">합칠 주제 고르기</option>
              {others.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </label>
          <p className="field-help">&lsquo;{title}&rsquo;의 논의·결정·할 일이 고른 주제 줄로 모여요. 항목은 지워지지 않고, 이 주제의 [되돌리기]로 다시 나눌 수 있어요.</p>
          <div className="btn-row">
            <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !into}>합치기</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>취소</button>
          </div>
        </form>
      )}
    </div>
  );
}

const SUB_TONE: Record<SubmissionState, "neutral" | "success" | "warning"> = { not_submitted: "neutral", submitted: "success", late_submitted: "warning", overdue: "warning" };
export function SubmissionBadge({ state }: { state: SubmissionState }) {
  return <Badge tone={SUB_TONE[state]}>{SUBMISSION_LABEL[state]}</Badge>;
}

// 결과물 제출: 이력은 팀원 모두, 링크 내기는 그 업무의 담당자·팀장만(서버가 다시 확인). 다시 내면 이력으로 쌓인다
function SubmissionBlock({ board, task, actions }: { board: Board; task: Board["tasks"][number]; actions: BoardActions }) {
  const me = board.members.find((m) => m.isMe)?.userId ?? null;
  const flow = actions.demoFlow;
  const canSubmit = (!actions.demo || !!flow) && (board.myRole === "leader" || (!!me && task.assignee?.userId === me));
  const [items, setItems] = useState<Sub[] | null>(null);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (actions.demo) { setItems(actions.demoSubmissions?.[task.id] ?? []); return; }
    const r = await api<{ items: Sub[] }>(`/api/teams/${board.teamId}/tasks/${task.id}/submissions`);
    setItems(r.body.data?.items ?? []);
  }, [actions.demo, actions.demoSubmissions, board.teamId, task.id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 역을 열 때 제출 이력을 서버에서 읽어 옴
  useEffect(() => { void load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (flow) { flow.submit(); return; } // 시연: 서버에 내지 않고 그 단계로
    const c = checkLink(url);
    if ("error" in c) { setMsg(c.error); return; }
    setBusy(true);
    const r = await api(`/api/teams/${board.teamId}/tasks/${task.id}/submissions`, json("POST", { url: c.url }));
    setBusy(false);
    setMsg(r.body.message);
    if (r.http === 201) { setUrl(""); await load(); await actions.refresh?.(); }
  }
  const p = `sub-${task.id.slice(0, 8)}`;
  return (
    <section aria-labelledby={`${p}-h`} className="sub-block">
      <h3 id={`${p}-h`} className="station-h">결과물 제출 <span className="muted small">{items ? `${items.length}번` : ""}</span></h3>
      <p className="small muted">마감 {task.due ? `${formatDate(task.due)} 23:59까지` : "정보 없음"}. 링크를 내도 진행 상태(끝남 여부)는 그대로예요.</p>
      {canSubmit ? (
        <form className="sub-form" onSubmit={submit}>
          <label className="sr-only" htmlFor={`${p}-u`}>결과물 링크(https)</label>
          <input id={`${p}-u`} type="url" inputMode="url" placeholder="https://" maxLength={2000} value={flow ? flow.link : url} readOnly={!!flow} data-demo-target="sub-input" onChange={(e) => setUrl(e.target.value)} />
          <button type="submit" className="btn btn-primary btn-sm" data-demo-target="sub-submit" disabled={busy || !(flow ? flow.link : url).trim()}>{items?.length ? "다시 내기" : "제출"}</button>
        </form>
      ) : !actions.demo && <p className="small muted">결과물은 담당자나 팀장이 낼 수 있어요.</p>}
      {msg && <p className="small station-msg" role="status">{msg}</p>}
      {items && items.length > 0 && (
        <ol className="sub-list" data-demo-target="sub-history">
          {items.map((x) => (
            <li key={x.id}>
              <a className="link sub-url" href={x.url} target="_blank" rel="noopener noreferrer nofollow">{x.url}<span className="sr-only"> (새 창)</span></a>
              <span className="small muted"><Meta items={[x.submittedBy?.name ?? "탈퇴한 팀원", formatDateTime(x.submittedAt), x.lateMinutes ? `지각 ${lateText(x.lateMinutes)}` : "정시"]} /></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

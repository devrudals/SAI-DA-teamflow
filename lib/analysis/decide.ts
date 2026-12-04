import "server-only";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { currentValues, insertLogs, setRow, type LogInput, type Row } from "@/lib/board/rows";
import { decisionChangedNudges } from "@/lib/board/edit";
import type { CompareResult } from "./compare";

// 반영 대기 후보 승인(B안 통합 P8, CLAUDE.md 3차 결정). 승인한 것만 팀 현황(tasks·decisions)에 들어간다.
// 권한: 팀장 또는 그 업무의 담당자(후보의 담당자, 기존 업무에 합칠 때는 그 업무의 담당자도). 결정·미결정·쟁점은 팀장만.
// 반영은 한 트랜잭션: 팀 잠금 → 후보가 아직 대기인지 확인(아니면 트랜잭션 전체 취소 → 409) → 업무·결정 쓰기 → change_log(승인한 사람) → 개인 요청.
// [반영] = AI 정리 그대로('AI 정리' 표시 유지), [고쳐서 반영] = 고친 사람 기록(edited_by), [새 업무로] = 비슷한 업무가 있어도 새로, [무시] = 거절.

type Actor = { id: string; role: "leader" | "member" };
type Sql = ReturnType<typeof db>;
export type MergeField = "title" | "assignee" | "due" | "requirements" | "status";
export type Target = { mode: "new" } | { mode: "merge"; taskId: string; fields?: MergeField[] };
export type DecideInput = { decision: "approve" | "edit" | "reject"; edited?: Record<string, string | null>; target?: Target };
export type DecideResult = { status: "approved" | "rejected"; taskId?: string; decisionId?: string; message: string };

const EDITABLE: Record<string, string[]> = {
  task: ["title", "assigneeUserId", "due", "requirements"],
  decision: ["content"],
  undecided: ["content"],
  issue: ["content"],
};
const ASSIGNMENT_BODY = "팀원이 대화에서 이 일을 맡겼어요. 다르면 바꿀 수 있어요.";

// 이미 결정된 후보면 0으로 나눠 트랜잭션 전체를 취소한다(동시에 두 사람이 눌러도 한 번만 반영)
const guard = (sql: Sql, table: "extractions" | "proposals", id: string) =>
  table === "extractions"
    ? sql`SELECT 1 / (CASE WHEN status = 'pending' THEN 1 ELSE 0 END) FROM extractions WHERE id = ${id}`
    : sql`SELECT 1 / (CASE WHEN status = 'pending' THEN 1 ELSE 0 END) FROM proposals WHERE id = ${id}`;

async function run(sql: Sql, q: unknown[]) {
  try {
    await sql.transaction(q.filter(Boolean) as never);
  } catch (e) {
    if ((e as { code?: string }).code === "22012") throw new ApiError(409, "이미 결정된 후보예요.");
    throw e;
  }
}

async function checkEdits(sql: Sql, teamId: string, kind: string, edited: Record<string, string | null>) {
  const allowed = EDITABLE[kind] ?? [];
  for (const [k, v] of Object.entries(edited)) {
    if (!allowed.includes(k)) throw new ApiError(400, `이 후보에서는 '${k}'를 고칠 수 없어요.`);
    if (k === "due" && v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ApiError(400, "마감은 YYYY-MM-DD 형식이어야 해요.");
    if ((k === "title" || k === "content") && (!v || !v.trim() || v.length > (k === "title" ? 100 : 500))) throw new ApiError(400, k === "title" ? "제목은 1~100자여야 해요." : "내용은 1~500자여야 해요.");
    if (k === "requirements" && v !== null && v.length > 2000) throw new ApiError(400, "수행 조건은 2000자까지예요.");
    if (k === "assigneeUserId" && v !== null) {
      const found = await sql`SELECT 1 FROM team_members WHERE team_id = ${teamId} AND user_id = ${v}`;
      if (!found.length) throw new ApiError(400, "이 팀의 구성원만 담당자로 정할 수 있어요.");
    }
  }
}

const nudge = (sql: Sql, teamId: string, recipient: string, title: string, taskId: string, key: string) => sql`
  INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, related_task_id, nudge_key)
  VALUES (${teamId}, ${recipient}, 'assignment', ${title.slice(0, 80)}, ${ASSIGNMENT_BODY}, '/team', ${taskId}, ${key})
  ON CONFLICT DO NOTHING`;

// 확인 필요(담당·마감이 비어 있는 채로 승인했을 때). 대화에서 묻지 않고 팀 현황 목록에만
function clarify(sql: Sql, teamId: string, uploadId: string | null, taskId: string, field: "assignee" | "due", reason: string, actor: string, logs: LogInput[]) {
  const id = crypto.randomUUID();
  logs.push({ teamId, entity: "clarification", entityId: id, action: "create", before: null, after: { taskId, field, reason }, actor, uploadId });
  return sql`INSERT INTO clarifications (id, team_id, upload_id, task_id, field, reason, ask_in_chat) VALUES (${id}, ${teamId}, ${uploadId}, ${taskId}, ${field}, ${reason}, false)`;
}
const assigneeReason = (note: unknown) => (/충돌|서로 다름/.test(String(note ?? "")) ? "conflict" : /연결 안 된|호칭|대화에 없는/.test(String(note ?? "")) ? "unknown_name" : "missing");

export function canDecideExtraction(kind: string, content: Row, actor: Actor, targetAssignee?: string | null) {
  if (actor.role === "leader") return true;
  if (kind !== "task") return false;
  return content.assigneeUserId === actor.id || (targetAssignee !== undefined && targetAssignee === actor.id);
}

export async function decideExtraction(id: string, actor: Actor, input: DecideInput, teamCheck: (teamId: string) => Promise<Actor>): Promise<DecideResult> {
  const sql = db();
  const [ex] = await sql`SELECT id, team_id, upload_id, kind, content, evidence_message_ids, status FROM extractions WHERE id = ${id}`;
  if (!ex) throw notFound("반영 대기 후보");
  const me = await teamCheck(ex.team_id as string);
  const teamId = ex.team_id as string;
  const uploadId = (ex.upload_id as string | null) ?? null;
  const kind = ex.kind as string;
  const content: Row = { ...(ex.content as Row) };
  const evidence = ex.evidence_message_ids as string[];
  if (!EDITABLE[kind]) throw new ApiError(400, "반영할 수 없는 후보예요.");

  // 기존 업무에 합치기: 같은 팀의 보이는 업무만
  const merge = input.target?.mode === "merge" && kind === "task" ? input.target : null;
  const target = merge
    ? (await sql`SELECT id, title, assignee_user_id, to_char(due, 'YYYY-MM-DD') AS due, status, requirements, evidence_message_ids FROM tasks WHERE id = ${merge.taskId} AND team_id = ${teamId} AND reverted_at IS NULL`)[0]
    : null;
  if (merge && !target) throw new ApiError(400, "합칠 업무를 찾을 수 없어요.");
  if (!canDecideExtraction(kind, content, me, target ? ((target.assignee_user_id as string | null) ?? null) : undefined)) {
    throw new ApiError(403, kind === "task" ? "팀장이나 그 업무의 담당자만 반영할 수 있어요." : "결정·미결정은 팀장이 반영해요.");
  }
  if (ex.status !== "pending") throw new ApiError(409, "이미 결정된 후보예요.");

  if (input.decision === "reject") {
    await run(sql, [guard(sql, "extractions", id), sql`UPDATE extractions SET status = 'rejected', decided_by = ${actor.id}, decided_at = now() WHERE id = ${id}`]);
    return { status: "rejected", message: "무시했어요. 팀 현황에 반영되지 않아요." };
  }

  const edited = input.decision === "edit" ? (input.edited ?? {}) : {};
  await checkEdits(sql, teamId, kind, edited);
  for (const [k, v] of Object.entries(edited)) {
    content[k] = v;
    if (k === "due") content.dueComputed = false; // 사람이 정한 날짜
    if (k === "assigneeUserId") Object.assign(content, { assigneeNote: null, assigneeAlias: null, assignedBy: actor.id, assignedVia: v === actor.id ? "self" : "answer" });
  }
  const human = Object.keys(edited).length > 0;
  const now = new Date().toISOString();
  const logs: LogInput[] = [];
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`, guard(sql, "extractions", id)];
  let result: DecideResult;

  if (kind === "task") {
    const assignee = (content.assigneeUserId as string | null) ?? null;
    const due = (content.due as string | null) ?? null;
    const doneIds = ((content.doneEvidenceIds as string[] | undefined) ?? []).filter(Boolean);
    const isDone = content.status === "done" && doneIds.length > 0;
    const title = String(content.title).slice(0, 100);
    const requirements = (content.requirements as string | null | undefined) ?? null;
    if (target) {
      // 고른 칸만 기존 업무에 반영(안 고르면 비교에서 '바뀜'으로 나온 칸). 후보에 값이 없는 칸은 건드리지 않는다
      const ch = (content.compare as CompareResult | undefined)?.changes;
      const fields = new Set<MergeField>(merge?.fields ?? [
        // 제목은 기본으로 바꾸지 않는다(화면의 기본 체크와 같음). 바꾸려면 fields에 title을 직접 넣는다
        ...(ch?.assignee.changed ? ["assignee" as const] : []), ...(ch?.due.changed ? ["due" as const] : []),
        ...(ch?.requirements.changed ? ["requirements" as const] : []), ...(isDone ? ["status" as const] : []),
      ]);
      // 다른 사람이 맡은 업무의 담당·마감·상태는 그 사람이나 팀장만(팀 현황 고치기와 같은 규칙)
      const owner = (target.assignee_user_id as string | null) ?? null;
      if ((fields.has("assignee") || fields.has("due") || fields.has("status")) && owner && owner !== actor.id && me.role !== "leader") {
        throw new ApiError(403, "다른 사람이 맡은 업무의 담당·마감·상태는 그 사람이나 팀장만 바꿀 수 있어요.");
      }
      const set: Row = {};
      if (fields.has("title") && title !== target.title) set.title = title;
      if (fields.has("assignee") && assignee && assignee !== owner) Object.assign(set, { assignee_user_id: assignee, assigned_by: content.assignedBy ?? actor.id, assigned_via: content.assignedVia ?? "answer" });
      if (fields.has("due") && due && due !== target.due) Object.assign(set, { due, due_computed: !!content.dueComputed });
      if (fields.has("requirements") && requirements && requirements !== target.requirements) set.requirements = requirements;
      if (fields.has("status") && isDone && target.status !== "done") Object.assign(set, { status: "done", done_evidence_message_ids: doneIds });
      const ev = [...new Set([...(target.evidence_message_ids as string[]), ...evidence])];
      const before = await currentValues("task", target.id as string, Object.keys(set));
      const changeSet = { ...set, evidence_message_ids: ev, ...(human ? { edited_by: actor.id, edited_at: now } : {}) };
      q.push(setRow(sql, "task", target.id as string, changeSet));
      if (Object.keys(set).length) logs.push({ teamId, entity: "task", entityId: target.id as string, action: "update", before: Object.fromEntries(Object.keys(set).map((k) => [k, before?.[k] ?? null])), after: set, actor: actor.id, uploadId });
      if (set.assignee_user_id && set.assignee_user_id !== actor.id && content.assignedVia !== "self") q.push(nudge(sql, teamId, set.assignee_user_id as string, String(target.title), target.id as string, `assign:${target.id}:${id}`));
      content.mergedInto = target.id;
      result = { status: "approved", taskId: target.id as string, message: Object.keys(set).length ? `'${target.title}' 업무에 반영했어요.` : `'${target.title}' 업무에 근거만 더했어요(바뀐 칸 없음).` };
    } else {
      const taskId = crypto.randomUUID();
      const status = isDone ? "done" : !assignee ? "needs_check" : content.status === "in_progress" ? "in_progress" : "planned";
      const alias = assignee ? null : ((content.assigneeAlias as string | null) ?? null);
      q.push(sql`
        INSERT INTO tasks (id, team_id, topic_id, title, assignee_user_id, assigned_by, assigned_via, due, due_computed, status, evidence_message_ids, done_evidence_message_ids,
                           origin, upload_id, assignee_alias, requirements, source_extraction_id, edited_by, edited_at)
        VALUES (${taskId}, ${teamId}, ${(content.topicId as string | null) ?? null}, ${title}, ${assignee}, ${assignee ? ((content.assignedBy as string | null) ?? actor.id) : null},
                ${assignee ? ((content.assignedVia as string | null) ?? "answer") : null}, ${due}, ${!!content.dueComputed}, ${status}, ${evidence}, ${isDone ? doneIds : []},
                'ai', ${uploadId}, ${alias}, ${requirements}, ${id}, ${human ? actor.id : null}, ${human ? now : null})`);
      logs.push({ teamId, entity: "task", entityId: taskId, action: "create", before: null, after: { title, assigneeUserId: assignee, due, status, requirements, extractionId: id }, actor: actor.id, uploadId });
      if (!assignee) q.push(clarify(sql, teamId, uploadId, taskId, "assignee", assigneeReason(content.assigneeNote), actor.id, logs));
      if (!due && !isDone) q.push(clarify(sql, teamId, uploadId, taskId, "due", "missing", actor.id, logs));
      if (assignee && assignee !== actor.id && content.assignedVia !== "self") q.push(nudge(sql, teamId, assignee, title, taskId, `assign:${taskId}`));
      result = { status: "approved", taskId, message: "팀 현황에 반영했어요." };
    }
  } else {
    const decisionId = crypto.randomUUID();
    const text = String(content.content ?? content.summary ?? "").slice(0, 500);
    const dk = kind === "decision" ? "decided" : "undecided";
    const supersedes = (content.supersedesId as string | null | undefined) ?? null;
    q.push(sql`
      INSERT INTO decisions (id, team_id, topic_id, content, kind, evidence_message_ids, origin, upload_id, supersedes_id, source_extraction_id, edited_by, edited_at)
      VALUES (${decisionId}, ${teamId}, ${(content.topicId as string | null) ?? null}, ${text}, ${dk}, ${evidence}, 'ai', ${uploadId}, ${supersedes}, ${id}, ${human ? actor.id : null}, ${human ? now : null})`);
    logs.push({ teamId, entity: "decision", entityId: decisionId, action: "create", before: null, after: { content: text, kind: dk, supersedesId: supersedes, extractionId: id }, actor: actor.id, uploadId });
    if (supersedes && dk === "decided") q.push(decisionChangedNudges(teamId, decisionId, text, actor.id));
    result = { status: "approved", decisionId, message: "팀 현황에 반영했어요." };
  }
  q.push(sql`UPDATE extractions SET status = 'approved', content = ${JSON.stringify(content)}, decided_by = ${actor.id}, decided_at = now() WHERE id = ${id}`);
  q.push(insertLogs(sql, logs));
  await run(sql, q);
  return result;
}

type After = {
  assignee?: { from?: unknown; to?: unknown; toUserId?: string | null; assignedBy?: string | null; assignedVia?: string | null };
  due?: { from?: unknown; to: unknown; computed?: boolean };
  title?: { from?: unknown; to: unknown };
  requirements?: { from?: unknown; to: unknown };
  status?: { from?: unknown; to: unknown; doneEvidenceIds?: string[] };
};

export function canDecideProposal(after: After, taskAssignee: string | null, actor: Actor) {
  return actor.role === "leader" || taskAssignee === actor.id || (!taskAssignee && after.assignee?.toUserId === actor.id);
}

// 기존 업무 변경 제안. [고쳐서 반영]은 바뀔 값(담당·마감·제목·수행 조건)을 사람이 고른 값으로
export async function decideProposal(id: string, actor: Actor, input: DecideInput, teamCheck: (teamId: string) => Promise<Actor>): Promise<DecideResult> {
  const sql = db();
  const [p] = await sql`
    SELECT p.id, p.team_id, p.task_id, p.after, p.status, p.evidence_message_ids, t.title, t.assignee_user_id, t.reverted_at
    FROM proposals p JOIN tasks t ON t.id = p.task_id WHERE p.id = ${id}`;
  if (!p) throw notFound("변경 제안");
  const me = await teamCheck(p.team_id as string);
  const teamId = p.team_id as string;
  const taskId = p.task_id as string;
  const after = { ...(p.after as After) };
  if (!canDecideProposal(after, (p.assignee_user_id as string | null) ?? null, me)) throw new ApiError(403, "팀장이나 그 업무의 담당자만 결정할 수 있어요.");
  if (p.status !== "pending") throw new ApiError(409, "이미 결정된 제안이에요.");
  if (input.decision === "reject") {
    await run(sql, [guard(sql, "proposals", id), sql`UPDATE proposals SET status = 'rejected', decided_by = ${actor.id}, decided_at = now() WHERE id = ${id}`]);
    return { status: "rejected", message: "무시했어요. 업무는 그대로예요." };
  }
  if (p.reverted_at) throw new ApiError(409, "되돌린 업무라 반영할 수 없어요.");
  const edited = input.decision === "edit" ? (input.edited ?? {}) : {};
  await checkEdits(sql, teamId, "task", edited);
  if ("assigneeUserId" in edited) after.assignee = { ...after.assignee, toUserId: edited.assigneeUserId, assignedBy: actor.id, assignedVia: edited.assigneeUserId === actor.id ? "self" : "answer" };
  if ("due" in edited) after.due = edited.due ? { to: edited.due, computed: false } : undefined;
  if ("title" in edited) after.title = { to: edited.title };
  if ("requirements" in edited) after.requirements = { to: edited.requirements };
  const human = Object.keys(edited).length > 0;

  const set: Row = {};
  const logs: LogInput[] = [];
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`, guard(sql, "proposals", id)];
  if (after.due?.to) Object.assign(set, { due: String(after.due.to), due_computed: !!after.due.computed });
  if (after.title?.to) set.title = String(after.title.to).slice(0, 100);
  if (after.requirements && after.requirements.to !== undefined) set.requirements = after.requirements.to === null ? null : String(after.requirements.to).slice(0, 2000);
  if (after.status?.to === "done") Object.assign(set, { status: "done", done_evidence_message_ids: after.status.doneEvidenceIds ?? [] });
  else if (after.status?.to) set.status = String(after.status.to);
  let unknownName = false;
  if (after.assignee) {
    if (after.assignee.toUserId) Object.assign(set, { assignee_user_id: after.assignee.toUserId, assigned_by: after.assignee.assignedBy ?? actor.id, assigned_via: after.assignee.assignedVia ?? "answer" });
    else unknownName = true; // 팀원과 연결 안 된 이름: 추측해 붙이지 않고 확인 필요로
  }
  if (human) Object.assign(set, { edited_by: actor.id, edited_at: new Date().toISOString() });
  const keys = Object.keys(set).filter((k) => k !== "edited_by" && k !== "edited_at");
  const before = await currentValues("task", taskId, keys);
  q.push(setRow(sql, "task", taskId, set));
  if (keys.length) logs.push({ teamId, entity: "task", entityId: taskId, action: "update", before: Object.fromEntries(keys.map((k) => [k, before?.[k] ?? null])), after: Object.fromEntries(keys.map((k) => [k, set[k]])), actor: actor.id, uploadId: null });
  if (unknownName) q.push(clarify(sql, teamId, null, taskId, "assignee", "unknown_name", actor.id, logs));
  const to = set.assignee_user_id as string | undefined;
  if (to && to !== actor.id && after.assignee?.assignedVia !== "self") q.push(nudge(sql, teamId, to, String(set.title ?? p.title), taskId, `assign:${taskId}:${id}`));
  q.push(sql`UPDATE proposals SET status = 'approved', after = ${JSON.stringify(after)}, decided_by = ${actor.id}, decided_at = now() WHERE id = ${id}`);
  q.push(insertLogs(sql, logs));
  await run(sql, q);
  return { status: "approved", taskId, message: unknownName ? "반영했어요. 담당자는 팀원과 연결되지 않아 '확인 필요'로 뒀어요." : "업무에 반영했어요." };
}

// [한 번에 반영]: 겹침·빈칸이 없고 내가 결정할 수 있는 후보만(서버가 다시 확인). 하나씩 반영하고, 못 한 것은 이유와 함께 돌려준다
export function quickEligible(kind: string, content: Row): boolean {
  if (kind === "decision" || kind === "undecided" || kind === "issue") return true;
  if (kind !== "task") return false;
  const cmp = content.compare as CompareResult | undefined;
  return !!content.assigneeUserId && !!content.due && !content.doneVague && (!cmp || cmp.type === "new_candidate");
}
export function quickEligibleProposal(after: After): boolean {
  return !after.assignee || !!after.assignee.toUserId;
}

export async function approveMany(teamId: string, actor: Actor, ids: { extractions: string[]; proposals: string[] }, teamCheck: (teamId: string) => Promise<Actor>) {
  const sql = db();
  const exs = ids.extractions.length ? await sql`SELECT id, kind, content FROM extractions WHERE id = ANY(${ids.extractions}::uuid[]) AND team_id = ${teamId} AND status = 'pending'` : [];
  const prs = ids.proposals.length ? await sql`SELECT id, after FROM proposals WHERE id = ANY(${ids.proposals}::uuid[]) AND team_id = ${teamId} AND status = 'pending'` : [];
  let approved = 0;
  const skipped: { id: string; reason: string }[] = [];
  for (const e of exs) {
    if (!quickEligible(e.kind as string, e.content as Row)) { skipped.push({ id: e.id as string, reason: "겹치거나 빈칸이 있어요" }); continue; }
    try { await decideExtraction(e.id as string, actor, { decision: "approve" }, teamCheck); approved++; } catch (err) { skipped.push({ id: e.id as string, reason: (err as Error).message }); }
  }
  for (const r of prs) {
    if (!quickEligibleProposal(r.after as After)) { skipped.push({ id: r.id as string, reason: "담당자를 골라야 해요" }); continue; }
    try { await decideProposal(r.id as string, actor, { decision: "approve" }, teamCheck); approved++; } catch (err) { skipped.push({ id: r.id as string, reason: (err as Error).message }); }
  }
  const missing = ids.extractions.length + ids.proposals.length - exs.length - prs.length;
  return { approved, skipped, missing };
}

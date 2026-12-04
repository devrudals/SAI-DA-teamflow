import "server-only";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { currentValues, insertLogs, setRow, type Entity, type Row } from "./rows";

// 팀 현황 고치기(설계 §6.1 역 상세 [고치기], §10.1 주제 합치기). 모든 변경은 change_log(고친 사람)에 남고 [되돌리기]로 취소할 수 있다.
// 권한(설계 §5.6-4): 다른 사람이 맡은 업무의 담당·마감·상태는 그 담당자 본인이나 팀장만. 담당이 비어 있으면 팀원 누구나 정할 수 있다.
// 다른 사람을 담당으로 정하면 정한 사람을 남기고 그 사람에게 개인 요청(assignment)을 보낸다(본인만 봄).
// 주제 합치기는 행을 옮기지 않고 topics.merged_into만 바꾼다(팀 현황이 합친 곳으로 모아 보여 주고, 되돌리면 그대로 돌아감).

type Actor = { id: string; role: "leader" | "member" };
export type EditInput =
  | { entity: "task"; id: string; set: { title?: string; assigneeUserId?: string | null; due?: string | null; status?: string; topicId?: string | null; requirements?: string | null } }
  | { entity: "decision"; id: string; set: { content?: string; kind?: string; topicId?: string | null } }
  | { entity: "topic_note"; id: string; set: { content?: string; topicId?: string | null } }
  | { entity: "topic"; id: string; set: { title?: string; mergeInto?: string } };

async function liveTopic(teamId: string, topicId: string) {
  const [t] = await db()`SELECT 1 FROM topics WHERE id = ${topicId} AND team_id = ${teamId} AND reverted_at IS NULL AND merged_into IS NULL`;
  if (!t) throw new ApiError(400, "옮길 주제를 찾을 수 없어요.");
}

export async function editItem(teamId: string, input: EditInput, actor: Actor) {
  const sql = db();
  const now = new Date().toISOString();
  const set: Row = {};
  const extra: unknown[] = [];
  let action: "update" | "merge" = "update";

  if (input.entity === "task") {
    const s = input.set;
    const cur = await currentValues("task", input.id, ["title", "assignee_user_id", "assigned_by", "assigned_via", "due", "due_computed", "status", "topic_id", "reverted_at", "requirements"]);
    if (!cur || cur.team_id !== teamId || cur.reverted_at) throw notFound("업무");
    const owner = cur.assignee_user_id as string | null;
    const touchesOwner = s.assigneeUserId !== undefined || s.due !== undefined || s.status !== undefined;
    if (touchesOwner && owner && owner !== actor.id && actor.role !== "leader") {
      throw new ApiError(403, "다른 사람이 맡은 일의 담당·마감·상태는 그 사람이나 팀장만 바꿀 수 있어요. 사이다에게 확인 요청을 부탁해 주세요.");
    }
    if (s.title !== undefined && s.title !== cur.title) set.title = s.title;
    // 수행 조건(P9): 내용 고치기라 팀원 누구나(바뀐 기록이 남고 되돌릴 수 있음). 비우면 '정보 없음'
    if (s.requirements !== undefined && (s.requirements || null) !== ((cur.requirements as string | null) ?? null)) set.requirements = s.requirements || null;
    if (s.assigneeUserId !== undefined && s.assigneeUserId !== owner) {
      if (s.assigneeUserId) {
        const [m] = await sql`SELECT 1 FROM team_members WHERE team_id = ${teamId} AND user_id = ${s.assigneeUserId}`;
        if (!m) throw new ApiError(400, "이 팀의 팀원이 아니에요.");
      }
      Object.assign(set, { assignee_user_id: s.assigneeUserId, assigned_by: s.assigneeUserId ? actor.id : null, assigned_via: s.assigneeUserId ? (s.assigneeUserId === actor.id ? "self" : "answer") : null });
      if (s.assigneeUserId && s.assigneeUserId !== actor.id) {
        extra.push(sql`INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, related_task_id, nudge_key)
          VALUES (${teamId}, ${s.assigneeUserId}, 'assignment', ${(s.title ?? cur.title) as string}, '팀원이 이 일을 맡겼어요. 다르면 바꿀 수 있어요.', '/team', ${input.id}, ${`assign:${input.id}:edit:${now}`})
          ON CONFLICT DO NOTHING`);
      }
    }
    if (s.due !== undefined && s.due !== cur.due) Object.assign(set, { due: s.due, due_computed: false });
    if (s.status !== undefined && s.status !== cur.status) set.status = s.status;
    if (s.topicId !== undefined && s.topicId !== cur.topic_id) { if (s.topicId) await liveTopic(teamId, s.topicId); set.topic_id = s.topicId; }
    // 담당이 생기면 '확인 필요'(담당 없음) 상태를 풀어 준다(사람이 상태를 직접 고르지 않았을 때만)
    if (set.assignee_user_id && cur.status === "needs_check" && s.status === undefined) set.status = "planned";
    if (!Object.keys(set).length) throw new ApiError(409, "바뀐 내용이 없어요.");
    return commit(teamId, "task", input.id, cur, set, actor, now, action, extra);
  }

  if (input.entity === "decision") {
    const s = input.set;
    const cur = await currentValues("decision", input.id, ["content", "kind", "topic_id", "reverted_at"]);
    if (!cur || cur.team_id !== teamId || cur.reverted_at) throw notFound("결정");
    if (s.content !== undefined && s.content !== cur.content) set.content = s.content;
    if (s.kind !== undefined && s.kind !== cur.kind) set.kind = s.kind;
    if (s.topicId !== undefined && s.topicId !== cur.topic_id) { if (s.topicId) await liveTopic(teamId, s.topicId); set.topic_id = s.topicId; }
    if (!Object.keys(set).length) throw new ApiError(409, "바뀐 내용이 없어요.");
    return commit(teamId, "decision", input.id, cur, set, actor, now, action, extra);
  }

  if (input.entity === "topic_note") {
    const s = input.set;
    const cur = await currentValues("topic_note", input.id, ["content", "topic_id", "reverted_at"]);
    if (!cur || cur.team_id !== teamId || cur.reverted_at) throw notFound("논의");
    if (s.content !== undefined && s.content !== cur.content) set.content = s.content;
    if (s.topicId !== undefined && s.topicId !== cur.topic_id) { if (s.topicId) await liveTopic(teamId, s.topicId); set.topic_id = s.topicId; }
    if (!Object.keys(set).length) throw new ApiError(409, "바뀐 내용이 없어요.");
    return commit(teamId, "topic_note", input.id, cur, set, actor, now, action, extra);
  }

  const s = input.set;
  const cur = await currentValues("topic", input.id, ["title", "merged_into", "reverted_at"]);
  if (!cur || cur.team_id !== teamId || cur.reverted_at || cur.merged_into) throw notFound("주제");
  if (s.mergeInto) {
    if (s.mergeInto === input.id) throw new ApiError(400, "같은 주제끼리는 합칠 수 없어요.");
    await liveTopic(teamId, s.mergeInto);
    set.merged_into = s.mergeInto;
    action = "merge";
  } else if (s.title !== undefined && s.title !== cur.title) set.title = s.title;
  if (!Object.keys(set).length) throw new ApiError(409, "바뀐 내용이 없어요.");
  return commit(teamId, "topic", input.id, cur, set, actor, now, action, extra);
}

async function commit(teamId: string, entity: Entity, id: string, cur: Row, set: Row, actor: Actor, now: string, action: "update" | "merge", extra: unknown[]) {
  const sql = db();
  const before: Row = {};
  for (const k of Object.keys(set)) before[k] = cur[k] ?? null;
  const q = [
    sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`,
    setRow(sql, entity, id, { ...set, edited_by: actor.id, edited_at: now }),
    insertLogs(sql, [{ teamId, entity, entityId: id, action, before, after: set, actor: actor.id, uploadId: null }]),
    ...extra,
  ].filter(Boolean);
  await sql.transaction(q as never);
  return { entity, id, before, after: set };
}

// 결정이 바뀌었을 때(설계 §6.7): 새 결정을 만들고(바뀌기 전 결정은 그대로, 노선도에 ◇로 이어짐) 다른 팀원에게 개인 요청 decision_changed.
export async function changeDecision(teamId: string, decisionId: string, content: string, actor: Actor) {
  const sql = db();
  const [d] = await sql`SELECT id, topic_id, kind, content FROM decisions WHERE id = ${decisionId} AND team_id = ${teamId} AND reverted_at IS NULL`;
  if (!d) throw notFound("결정");
  if (d.kind !== "decided") throw new ApiError(400, "정해진 결정만 바꿀 수 있어요. 쟁점은 [고치기]로 결정으로 바꿔 주세요.");
  if (String(d.content).trim() === content.trim()) throw new ApiError(409, "바뀐 내용이 없어요.");
  const [{ id }] = await sql`SELECT gen_random_uuid() AS id`;
  const now = new Date().toISOString();
  await sql.transaction([
    sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`,
    sql`INSERT INTO decisions (id, team_id, topic_id, content, kind, origin, supersedes_id, edited_by, edited_at) VALUES (${id}, ${teamId}, ${d.topic_id}, ${content}, 'decided', 'human', ${decisionId}, ${actor.id}, ${now})`,
    insertLogs(sql, [{ teamId, entity: "decision", entityId: id as string, action: "create", before: null, after: { content, kind: "decided", supersedesId: decisionId }, actor: actor.id, uploadId: null }])!,
    decisionChangedNudges(teamId, id as string, content, actor.id),
  ] as never);
  return { id: id as string, supersedesId: decisionId };
}

// 바뀐 결정 알림: 그 팀의 다른 팀원 모두에게(본인만 보는 개인 요청). 같은 결정은 한 번만(nudge_key).
export function decisionChangedNudges(teamId: string, decisionId: string, content: string, exceptUserId: string | null) {
  return db()`
    INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, nudge_key)
    SELECT ${teamId}, tm.user_id, 'decision_changed', ${content.slice(0, 80)}, '결정이 바뀌었어요. 팀 현황에서 확인하고 [확인했어요]를 눌러 주세요. 확인은 동의가 아니에요.',
           ${`/team?station=d:${decisionId}`}, ${`decision_changed:${decisionId}`}
    FROM team_members tm WHERE tm.team_id = ${teamId} AND tm.user_id IS DISTINCT FROM ${exceptUserId}::uuid
    ON CONFLICT DO NOTHING`;
}

// [확인했어요]: 본인 것만 저장·취소. 바뀐 결정(supersedes_id 있음)만. 돌려주는 값은 개수와 본인 여부뿐.
export async function ackDecision(teamId: string, decisionId: string, userId: string, on: boolean) {
  const sql = db();
  const [d] = await sql`SELECT 1 FROM decisions WHERE id = ${decisionId} AND team_id = ${teamId} AND supersedes_id IS NOT NULL AND reverted_at IS NULL`;
  if (!d) throw notFound("바뀐 결정");
  if (on) await sql`INSERT INTO decision_acks (decision_id, team_id, user_id) VALUES (${decisionId}, ${teamId}, ${userId}) ON CONFLICT DO NOTHING`;
  else await sql`DELETE FROM decision_acks WHERE decision_id = ${decisionId} AND user_id = ${userId}`;
  const [c] = await sql`
    SELECT (SELECT count(*)::int FROM team_members WHERE team_id = ${teamId}) AS total,
           (SELECT count(*)::int FROM decision_acks WHERE decision_id = ${decisionId}) AS acked,
           EXISTS (SELECT 1 FROM decision_acks WHERE decision_id = ${decisionId} AND user_id = ${userId}) AS mine`;
  return { total: c.total as number, acked: c.acked as number, mine: c.mine as boolean };
}

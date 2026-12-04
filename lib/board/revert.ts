import "server-only";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { currentValues, insertLogs, setRow, type Entity, type LogInput, type Row } from "./rows";

// 되돌리기(PROGRESS.md 체크포인트 4 충돌 규칙)
// 1) 항목 되돌리기 = 그 항목의 마지막 변경 하나 취소(만든 것이면 숨김, 바꾼 것이면 직전 값). 되돌리기도 기록되어 다시 되돌릴 수 있다.
//    담당자가 바뀌는 되돌리기는 지금 담당자 본인이나 팀장만.
// 2) 파일 되돌리기 = 그 업로드가 만든·바꾼 것 중 그 뒤 아무도 건드리지 않은 것만, 한 트랜잭션으로. 건드린 것은 건너뛰고 개수를 알린다.
//    P8: 그 업로드의 반영 대기 후보·제안은 닫는다. 사람이 승인해 반영한 것은 승인 기록(사람)이 있어 건너뛴다.

export type RevertResult = { entity: Entity; id: string; restored: Row };

const ENTITIES: Entity[] = ["topic", "topic_note", "task", "decision", "clarification"];

function hideSet(entity: Entity): Row {
  return entity === "clarification" ? { status: "dismissed", answered_at: new Date().toISOString() } : { reverted_at: new Date().toISOString() };
}
function unhideBefore(entity: Entity): Row {
  return entity === "clarification" ? { status: "open", answered_at: null } : { reverted_at: null };
}

export async function revertEntity(teamId: string, entity: Entity, id: string, actor: { id: string; role: "leader" | "member" }): Promise<RevertResult> {
  if (!ENTITIES.includes(entity)) throw new ApiError(400, "되돌릴 수 없는 항목이에요.");
  const sql = db();
  const [last] = await sql`SELECT id, action, before, after FROM change_log WHERE team_id = ${teamId} AND entity = ${entity} AND entity_id = ${id} ORDER BY id DESC LIMIT 1`;
  if (!last) throw notFound("되돌릴 기록");
  const set: Row = last.action === "create" ? hideSet(entity) : ((last.before as Row | null) ?? {});
  if (!Object.keys(set).length) throw new ApiError(409, "되돌릴 내용이 없어요.");
  const now = await currentValues(entity, id, Object.keys(set).concat(entity === "task" ? ["assignee_user_id"] : []));
  if (!now || now.team_id !== teamId) throw notFound("항목");
  if (entity === "task" && "assignee_user_id" in set && set.assignee_user_id !== now.assignee_user_id) {
    if (actor.role !== "leader" && now.assignee_user_id !== actor.id) throw new ApiError(403, "담당자를 바꾸는 되돌리기는 담당자 본인이나 팀장만 할 수 있어요.");
  }
  const before: Row = {};
  for (const k of Object.keys(set)) before[k] = now[k] ?? null;
  if (last.action === "create") Object.assign(before, unhideBefore(entity));
  const q = setRow(sql, entity, id, entity === "task" || entity === "decision" || entity === "topic" || entity === "topic_note" ? { ...set, edited_by: actor.id, edited_at: new Date().toISOString() } : set);
  const log = insertLogs(sql, [{ teamId, entity, entityId: id, action: "revert", before, after: set, actor: actor.id, uploadId: null }]);
  await sql.transaction([q, log].filter(Boolean) as never);
  return { entity, id, restored: set };
}

export type UploadRevertResult = { reverted: number; skipped: number; dismissedQuestions: number; note: string };

export async function revertUpload(uploadId: string, actor: { id: string }): Promise<UploadRevertResult> {
  const sql = db();
  const [u] = await sql`SELECT id, team_id, reverted_at FROM uploads WHERE id = ${uploadId}`;
  if (!u) throw notFound("업로드");
  if (u.reverted_at) throw new ApiError(409, "이미 되돌린 파일이에요.");
  const teamId = u.team_id as string;
  // 이 업로드가 AI로 반영한 기록, 그리고 같은 항목에 그 뒤 다른 기록(사람·다른 업로드)이 있는지
  const entries = await sql`
    SELECT c.id, c.entity, c.entity_id, c.action, c.before,
           EXISTS (SELECT 1 FROM change_log l WHERE l.entity = c.entity AND l.entity_id = c.entity_id AND l.id > c.id
                   AND NOT (l.upload_id IS NOT DISTINCT FROM ${uploadId}::uuid AND l.actor_user_id IS NULL)) AS touched
    FROM change_log c
    WHERE c.upload_id = ${uploadId} AND c.actor_user_id IS NULL AND c.action IN ('create', 'update')
    ORDER BY c.id DESC`;
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`];
  const logs: LogInput[] = [];
  let reverted = 0, skipped = 0, dismissed = 0;
  const done = new Set<string>();
  for (const e of entries) {
    const entity = e.entity as Entity;
    const key = `${entity}:${e.entity_id}`;
    if (e.touched) { if (!done.has(key)) skipped++; done.add(key); continue; }
    if (done.has(key)) continue;
    done.add(key);
    const set: Row = e.action === "create" ? hideSet(entity) : ((e.before as Row | null) ?? {});
    const s = setRow(sql, entity, e.entity_id as string, set);
    if (!s) continue;
    q.push(s);
    logs.push({ teamId, entity, entityId: e.entity_id as string, action: "revert_upload", before: null, after: set, actor: actor.id, uploadId });
    if (entity === "clarification") dismissed++; else reverted++;
  }
  // 이 업로드의 남은 열린 확인 필요도 닫는다
  // (사람이 후보를 승인하면서 생긴 확인 필요는 그 업무가 남으므로 그대로 둔다)
  q.push(sql`
    UPDATE clarifications c SET status = 'dismissed', answered_at = now() WHERE c.upload_id = ${uploadId} AND c.status = 'open'
      AND NOT EXISTS (SELECT 1 FROM change_log l WHERE l.entity = 'clarification' AND l.entity_id = c.id AND l.action = 'create' AND l.actor_user_id IS NOT NULL)`);
  // 이 업로드에서 나온 반영 대기 후보·제안도 닫는다(P8: 승인 전이라 팀 현황에는 없던 것). 이미 승인한 것은 위 규칙대로 사람이 건드린 것으로 둔다
  q.push(sql`UPDATE extractions SET status = 'rejected', decided_by = ${actor.id}, decided_at = now() WHERE upload_id = ${uploadId} AND status = 'pending'`);
  q.push(sql`
    UPDATE proposals p SET status = 'rejected', decided_by = ${actor.id}, decided_at = now()
    WHERE p.team_id = ${teamId} AND p.status = 'pending' AND p.created_at >= (SELECT created_at FROM uploads WHERE id = ${uploadId})
      AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = ANY(p.evidence_message_ids)
                  AND m.upload_id = (SELECT coalesce(reanalysis_of, id) FROM uploads WHERE id = ${uploadId}))`);
  q.push(sql`UPDATE uploads SET reverted_at = now(), reverted_by = ${actor.id} WHERE id = ${uploadId}`);
  logs.push({ teamId, entity: "upload", entityId: uploadId, action: "revert_upload", before: null, after: { reverted: reverted, skipped }, actor: actor.id, uploadId });
  const lq = insertLogs(sql, logs);
  if (lq) q.push(lq);
  await sql.transaction(q as never); // 전부 성공하거나 전부 실패
  return {
    reverted, skipped, dismissedQuestions: dismissed,
    note: skipped ? `${skipped}개는 그 뒤에 고쳐져서 그대로 뒀어요.` : "이미 보낸 개인 요청·카톡 알림은 취소되지 않아요.",
  };
}

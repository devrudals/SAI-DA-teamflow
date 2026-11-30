import "server-only";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { insertLogs, setRow, type Row } from "./rows";

// 확인 필요 질문에 답하기(설계 §5.6-3). 답할 수 있는 사람: 그 파일을 올린 사람, 팀장, 그 업무의 담당자, 자기가 맡겠다고 답하는 본인.
// 담당을 다른 사람으로 정하면 정한 사람(답한 사람)을 남기고 담당자에게 개인 요청(assignment).
export type Answer = { assigneeUserId?: string; due?: string; done?: boolean; unknown?: boolean };

export async function answerClarification(id: string, actor: { id: string }, a: Answer) {
  const sql = db();
  const [c] = await sql`
    SELECT c.id, c.team_id, c.task_id, c.field, c.status, c.upload_id, u.uploaded_by, t.assignee_user_id, t.title, t.status AS task_status,
           to_char(t.due, 'YYYY-MM-DD') AS due, tm.role
    FROM clarifications c JOIN tasks t ON t.id = c.task_id
    LEFT JOIN uploads u ON u.id = c.upload_id
    LEFT JOIN team_members tm ON tm.team_id = c.team_id AND tm.user_id = ${actor.id}
    WHERE c.id = ${id}`;
  if (!c) throw notFound("확인 필요 질문");
  if (!c.role) throw new ApiError(403, "이 팀의 팀원만 답할 수 있어요.");
  if (c.status !== "open") throw new ApiError(409, "이미 답한 질문이에요.");
  const selfClaim = c.field === "assignee" && a.assigneeUserId === actor.id;
  if (!(c.uploaded_by === actor.id || c.role === "leader" || c.assignee_user_id === actor.id || selfClaim)) {
    throw new ApiError(403, "파일을 올린 사람, 팀장, 담당자만 답할 수 있어요.");
  }
  const teamId = c.team_id as string;
  const now = new Date().toISOString();
  const q: unknown[] = [];
  const taskSet: Row = {};
  const taskBefore: Row = {};
  if (!a.unknown) {
    if (c.field === "assignee") {
      if (!a.assigneeUserId) throw new ApiError(400, "담당자를 골라 주세요.");
      const [m] = await sql`SELECT 1 FROM team_members WHERE team_id = ${teamId} AND user_id = ${a.assigneeUserId}`;
      if (!m) throw new ApiError(400, "이 팀의 팀원이 아니에요.");
      Object.assign(taskBefore, { assignee_user_id: c.assignee_user_id, status: c.task_status });
      Object.assign(taskSet, { assignee_user_id: a.assigneeUserId, assigned_by: actor.id, assigned_via: a.assigneeUserId === actor.id ? "self" : "answer" });
      if (c.task_status === "needs_check") taskSet.status = "planned";
      if (a.assigneeUserId !== actor.id) {
        q.push(sql`INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, related_task_id, nudge_key)
          VALUES (${teamId}, ${a.assigneeUserId}, 'assignment', ${c.title as string}, '팀원이 이 일을 맡겼어요. 다르면 바꿀 수 있어요.', '/team', ${c.task_id as string}, ${`assign:${c.task_id}:answer:${id}`})
          ON CONFLICT DO NOTHING`);
      }
    } else if (c.field === "due") {
      if (!a.due || !/^\d{4}-\d{2}-\d{2}$/.test(a.due)) throw new ApiError(400, "마감 날짜를 골라 주세요.");
      Object.assign(taskBefore, { due: c.due });
      Object.assign(taskSet, { due: a.due, due_computed: false });
    } else if (c.field === "done") {
      if (typeof a.done !== "boolean") throw new ApiError(400, "끝났는지 골라 주세요.");
      Object.assign(taskBefore, { status: c.task_status });
      Object.assign(taskSet, { status: a.done ? "done" : "in_progress" });
    }
  }
  const answerSet: Row = { status: "answered", answer: a, answered_by: actor.id, answered_at: now };
  q.push(setRow(sql, "clarification", id, answerSet));
  if (Object.keys(taskSet).length) q.push(setRow(sql, "task", c.task_id as string, { ...taskSet, edited_by: actor.id, edited_at: now }));
  q.push(insertLogs(sql, [
    { teamId, entity: "clarification", entityId: id, action: "answer", before: { status: "open", answer: null, answered_by: null, answered_at: null }, after: answerSet, actor: actor.id, uploadId: null },
    ...(Object.keys(taskSet).length ? [{ teamId, entity: "task" as const, entityId: c.task_id as string, action: "update", before: taskBefore, after: taskSet, actor: actor.id, uploadId: null }] : []),
  ]));
  await sql.transaction(q.filter(Boolean) as never);
  return { id, taskId: c.task_id as string, applied: taskSet };
}

import type { NextRequest } from "next/server";
import { ApiError, handle, notFound, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams, ProposalDecisionBody } from "@/schemas/api";

// POST /api/proposals/[id]/decide — 기존 업무 변경 제안 승인·거절. 팀장 또는 그 업무의 담당자만. 승인해야 업무가 바뀐다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/proposals/[id]/decide">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const { decision } = await parseJson(req, ProposalDecisionBody);
  const sql = db();
  const [p] = await sql`
    SELECT p.id, p.team_id, p.task_id, p.after, p.status, t.assignee_user_id
    FROM proposals p JOIN tasks t ON t.id = p.task_id WHERE p.id = ${id}`;
  if (!p) throw notFound("변경 제안");
  const me = await requireTeamMember(user, p.team_id as string);
  if (!(me.role === "leader" || p.assignee_user_id === user.id)) throw new ApiError(403, "팀장이나 그 업무의 담당자만 결정할 수 있어요.");
  if (p.status !== "pending") throw new ApiError(409, "이미 결정된 제안이에요.");

  if (decision === "reject") {
    await sql`UPDATE proposals SET status = 'rejected', decided_by = ${user.id}, decided_at = now() WHERE id = ${id} AND status = 'pending'`;
    return ok({ status: "rejected" }, "제안을 거절했어요. 업무는 그대로예요.");
  }
  const after = p.after as Record<string, { to: unknown; toUserId?: string | null; computed?: boolean }>;
  const queries = [sql`UPDATE proposals SET status = 'approved', decided_by = ${user.id}, decided_at = now() WHERE id = ${id} AND status = 'pending'`];
  if (after.due) queries.push(sql`UPDATE tasks SET due = ${String(after.due.to)}, due_computed = ${Boolean(after.due.computed)}, updated_at = now() WHERE id = ${p.task_id}`);
  if (after.title) queries.push(sql`UPDATE tasks SET title = ${String(after.title.to)}, updated_at = now() WHERE id = ${p.task_id}`);
  if (after.assignee) {
    // 팀원과 연결된 이름이면 담당자를 바꾸고, 아니면 확인 필요로 둔다(추측해서 붙이지 않음)
    queries.push(after.assignee.toUserId
      ? sql`UPDATE tasks SET assignee_user_id = ${after.assignee.toUserId}, updated_at = now() WHERE id = ${p.task_id}`
      : sql`UPDATE tasks SET status = 'needs_check', updated_at = now() WHERE id = ${p.task_id}`);
  }
  await sql.transaction(queries);
  return ok({ status: "approved" }, "제안을 승인해 업무를 바꿨어요.");
});

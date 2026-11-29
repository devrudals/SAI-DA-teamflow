import type { NextRequest } from "next/server";
import { handle, notImplemented, ok } from "@/lib/api/response";
import { parseJson, parseParams, parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams, PatchTaskBody, TasksQuery } from "@/schemas/api";

// GET /api/teams/[id]/tasks?status= — 승인된 업무 목록
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const { status } = parseQuery(req, TasksQuery);
  // tasks에는 사람이 승인한 업무만 있다(AI 후보는 extractions에 대기)
  const rows = await db()`
    SELECT t.id, t.title, t.assignee_user_id, u.nickname AS assignee_nickname, to_char(t.due, 'YYYY-MM-DD') AS due, t.due_computed, t.status, t.evidence_message_ids, t.updated_at
    FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
    WHERE t.team_id = ${id} AND (${status ?? null}::text IS NULL OR t.status = ${status ?? null})
    ORDER BY t.due NULLS LAST, t.created_at`;
  const items = rows.map((r) => ({
    id: r.id, title: r.title, assigneeUserId: r.assignee_user_id ?? null, assigneeNickname: r.assignee_nickname ?? null,
    due: (r.due as string | null) ?? null, dueComputed: r.due_computed, status: r.status, evidenceMessageIds: r.evidence_message_ids, updatedAt: r.updated_at,
  }));
  return ok({ items }, items.length ? "" : "아직 승인된 업무가 없어요.");
});

// PATCH /api/teams/[id]/tasks — 업무 변경(사용자 승인 후 실행되는 작업)
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  await parseJson(req, PatchTaskBody);
  return notImplemented("업무 변경 저장", "5·8단계");
});

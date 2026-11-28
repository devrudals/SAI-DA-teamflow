import type { NextRequest } from "next/server";
import { handle, notImplemented, ok } from "@/lib/api/response";
import { parseJson, parseParams, parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { IdParams, PatchTaskBody, TasksQuery } from "@/schemas/api";

// GET /api/teams/[id]/tasks?status= — 승인된 업무 목록(5·8단계에서 DB 조회)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  parseQuery(req, TasksQuery);
  return ok({ items: [] }, "아직 저장된 업무가 없어요.");
});

// PATCH /api/teams/[id]/tasks — 업무 변경(사용자 승인 후 실행되는 작업)
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  await parseJson(req, PatchTaskBody);
  return notImplemented("업무 변경 저장", "5·8단계");
});

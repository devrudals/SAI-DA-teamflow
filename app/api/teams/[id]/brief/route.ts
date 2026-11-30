import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { loadBrief, markSeen } from "@/lib/board/brief";
import { IdParams } from "@/schemas/api";

// GET  /api/teams/[id]/brief — 들어올 때 브리핑(설계 §4.2): 내 마지막 방문 이후 바뀐 것 수, 오늘 마감인 내 업무 수.
// POST /api/teams/[id]/brief — 이번 방문을 기록(마지막 방문 시각 = 지금). 본인 것만 읽고 쓴다.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/brief">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  return ok(await loadBrief(id, user.id));
});

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/brief">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  await markSeen(id, user.id);
  return ok({ seen: true });
});

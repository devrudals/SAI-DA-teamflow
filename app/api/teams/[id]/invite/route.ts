import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { IdParams } from "@/schemas/api";

// POST /api/teams/[id]/invite — 초대 링크 만들기(팀 구성원만)
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/invite">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  return notImplemented("초대 링크 만들기", "5단계");
});

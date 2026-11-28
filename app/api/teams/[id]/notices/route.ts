import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { IdParams } from "@/schemas/api";

// GET /api/teams/[id]/notices — 팀 전체 공지·마감 리마인드·전체 의견 요청(팀 구성원 모두 봄)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/notices">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  return ok({ items: [] }, "아직 팀 공지가 없어요.");
});

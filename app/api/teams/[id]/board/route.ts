import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { loadBoard } from "@/lib/board/service";
import { IdParams } from "@/schemas/api";

// GET /api/teams/[id]/board — 팀 현황 한 번에(주제·업무·결정·확인 필요·팀 공지·팀원). 팀 구성원만.
// 개인 요청·리마인드·편지는 넣지 않는다(본인 화면에서 따로 받음).
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/board">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  return ok(await loadBoard(id, { id: user.id, role: m.role }));
});

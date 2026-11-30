import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { revertEntity } from "@/lib/board/revert";
import { IdParams, RevertBody } from "@/schemas/api";

// POST /api/teams/[id]/revert — 항목 하나의 마지막 변경 되돌리기(팀원 누구나, 기록 남김. 담당자가 바뀌면 본인·팀장만)
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/revert">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const body = await parseJson(req, RevertBody);
  return ok(await revertEntity(id, body.entity, body.id, { id: user.id, role: m.role }), "되돌렸어요. 다시 되돌릴 수도 있어요.");
});

import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { approveMany } from "@/lib/analysis/decide";
import { ApproveManyBody, IdParams } from "@/schemas/api";

// POST /api/teams/[id]/extractions/approve — [한 번에 반영]. 겹침·빈칸이 없고 내가 결정할 수 있는 후보만 서버가 다시 골라 하나씩 반영한다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/extractions/approve">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const me = await requireTeamMember(user, id);
  const body = await parseJson(req, ApproveManyBody);
  const r = await approveMany(id, { id: user.id, role: me.role }, body, async (teamId) => ({ id: user.id, role: (await requireTeamMember(user, teamId)).role }));
  return ok(r, r.skipped.length ? `${r.approved}개를 반영했어요. ${r.skipped.length}개는 하나씩 확인해 주세요.` : `${r.approved}개를 반영했어요.`);
});

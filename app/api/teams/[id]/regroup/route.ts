import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { regroupTeam } from "@/lib/board/runs";
import { IdParams } from "@/schemas/api";

// POST /api/teams/[id]/regroup — [주제 다시 묶기]: AI 정리 항목(사람이 고친 것 제외)을 AI 1번 호출로 주제에 다시 배치.
// 새 업무·마감·담당자는 만들지 않는다. 결과는 runId로 한 번에 되돌릴 수 있다(POST /api/teams/[id]/runs).
export const maxDuration = 60;
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/regroup">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const r = await regroupTeam(id, { id: user.id, role: m.role });
  return ok(r, `주제 ${r.topics}개로 묶었어요, 주제 없이 ${r.loose}개.`);
});

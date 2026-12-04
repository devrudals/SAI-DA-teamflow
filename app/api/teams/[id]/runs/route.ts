import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { revertRun } from "@/lib/board/runs";
import { IdParams, RunRevertBody } from "@/schemas/api";

// POST /api/teams/[id]/runs — 정리 실행([주제 다시 묶기]·[이 대화 다시 정리하기]) 한 번에 되돌리기. 그 뒤 고친 항목은 건너뜀
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/runs">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const { runId } = await parseJson(req, RunRevertBody);
  const r = await revertRun(id, runId, { id: user.id, role: m.role });
  return ok(r, `${r.reverted}개를 되돌렸어요. ${r.note}`);
});

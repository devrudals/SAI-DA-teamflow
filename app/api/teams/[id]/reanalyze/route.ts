import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { reanalyzeUpload } from "@/lib/board/runs";
import { IdParams, ReanalyzeBody } from "@/schemas/api";

// POST /api/teams/[id]/reanalyze — [이 대화 다시 정리하기]: 그 업로드의 AI 정리(사람이 고치지 않은 것)를 숨기고 메시지를 다시 분석할
// 정리용 업로드를 만든다. 이어서 /api/uploads/<새 ID>/plan·batch로 정리한다. runId로 한 번에 되돌릴 수 있다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/reanalyze">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const { uploadId } = await parseJson(req, ReanalyzeBody);
  return ok(await reanalyzeUpload(id, uploadId, { id: user.id, role: m.role }), "예전 정리를 숨기고 다시 정리할 준비를 했어요.", 201);
});

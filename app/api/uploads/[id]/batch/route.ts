import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { runNextBatch } from "@/lib/analysis/pipeline";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/batch — 다음 대화 묶음 하나를 AI로 정리하고 검증을 통과하면 바로 반영(묶음별 요청).
// 실패한 묶음은 이유와 함께 남고(failures), 나머지 묶음은 계속 정리할 수 있다. ran이 null이면 남은 묶음 없음.
export const maxDuration = 60;
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/batch">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  return ok(await runNextBatch(id));
});

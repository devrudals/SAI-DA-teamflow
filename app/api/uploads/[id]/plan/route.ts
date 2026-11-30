import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { planUpload } from "@/lib/analysis/pipeline";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/plan — 주제 묶기: 새 메시지를 대화 묶음으로 나눠 적어 둔다(AI 없음). 팀원 전원 동의가 없으면 409.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/plan">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  return ok(await planUpload(id));
});

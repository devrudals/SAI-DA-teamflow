import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { retryFailed } from "@/lib/analysis/pipeline";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/retry — 실패한 묶음만 다시 대기로(그다음 batch를 다시 부르면 됨)
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/retry">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  return ok(await retryFailed(id));
});

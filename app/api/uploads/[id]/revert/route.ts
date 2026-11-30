import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { revertUpload } from "@/lib/board/revert";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/revert — 파일 단위 되돌리기(전부 성공 또는 전부 실패). 그 뒤 사람이 고친 항목은 건너뛰고 개수를 알려 준다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/revert">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  const r = await revertUpload(id, user);
  return ok(r, `${r.reverted}개를 되돌렸어요. ${r.note}`);
});

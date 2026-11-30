import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { runAll } from "@/lib/analysis/pipeline";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/analyze — 한 번에 끝까지 정리(주제 묶기 → 묶음마다 정리·자동 반영). 화면은 plan·batch로 단계별로 부른다.
// 팀원 전원 동의가 없으면 409. 실패한 묶음은 failures에 이유와 함께 남는다(POST /retry 후 다시).
export const maxDuration = 60;
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/analyze">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  const p = await runAll(id, { maxBatches: 3 });
  const s = p.summary;
  return ok(p, `주제 ${s.topics}개를 정리했어요. 해결 ${s.resolved}개, 확인 필요 ${s.checks}개예요.${p.failed ? ` 묶음 ${p.failed}개는 실패했어요.` : ""}${p.pending ? ` 남은 묶음 ${p.pending}개는 다시 눌러 정리해요.` : ""}`);
});

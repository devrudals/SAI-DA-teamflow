import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { decideExtraction } from "@/lib/analysis/decide";
import { ExtractionDecisionBody, IdParams } from "@/schemas/api";

// POST /api/extractions/[id]/decide — 반영 대기 후보 [반영]·[고쳐서 반영]·[새 업무로]·[무시]. 팀장 또는 그 업무의 담당자만(결정·미결정은 팀장).
// 승인(수정 포함)한 것만 팀 현황(tasks·decisions)에 들어간다. target.mode=merge면 가장 비슷한 기존 업무에 고른 칸만 반영.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/extractions/[id]/decide">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, ExtractionDecisionBody);
  const r = await decideExtraction(id, { id: user.id, role: "member" }, body, async (teamId) => ({ id: user.id, role: (await requireTeamMember(user, teamId)).role }));
  return ok({ status: r.status, taskId: r.taskId ?? null, decisionId: r.decisionId ?? null }, r.message);
});

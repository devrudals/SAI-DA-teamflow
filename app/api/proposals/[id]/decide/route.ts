import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { decideProposal } from "@/lib/analysis/decide";
import { IdParams, ProposalDecisionBody } from "@/schemas/api";

// POST /api/proposals/[id]/decide — 기존 업무 변경 제안(담당·마감·제목·수행 조건·완료) [반영]·[고쳐서 반영]·[무시]. 팀장 또는 그 업무의 담당자만. 승인해야 업무가 바뀐다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/proposals/[id]/decide">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, ProposalDecisionBody);
  const r = await decideProposal(id, { id: user.id, role: "member" }, body, async (teamId) => ({ id: user.id, role: (await requireTeamMember(user, teamId)).role }));
  return ok({ status: r.status, taskId: r.taskId ?? null }, r.message);
});

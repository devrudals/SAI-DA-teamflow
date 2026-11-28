import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams, ProposalDecisionBody } from "@/schemas/api";

// POST /api/proposals/[id]/decide — 기존 업무 변경 제안 승인·거절(8단계).
// 5단계: 제안의 팀을 조회해 구성원·권한 확인.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/proposals/[id]/decide">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  await parseJson(req, ProposalDecisionBody);
  throw notFound("변경 제안");
});

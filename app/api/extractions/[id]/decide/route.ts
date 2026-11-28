import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { ExtractionDecisionBody, IdParams } from "@/schemas/api";

// POST /api/extractions/[id]/decide — AI 추출 후보 승인·수정·거절. 팀장 또는 해당 업무 담당자만(8단계).
// 5단계: 후보의 팀을 조회해 구성원·권한 확인.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/extractions/[id]/decide">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  await parseJson(req, ExtractionDecisionBody);
  throw notFound("분석 후보");
});

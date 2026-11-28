import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/analyze — AI 분석 시작(8단계). 팀원 전원 동의가 없으면 막는다(7단계).
// 5단계: 업로드의 팀을 조회해 구성원 확인.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/analyze">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  throw notFound("업로드");
});

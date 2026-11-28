import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams } from "@/schemas/api";

// GET /api/uploads/[id] — 업로드 결과(전체 줄·새 메시지·중복·해석 실패 수)
// 5단계: 업로드를 조회해 팀 ID를 얻은 뒤 requireTeamMember로 구성원인지 확인한다.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  throw notFound("업로드");
});

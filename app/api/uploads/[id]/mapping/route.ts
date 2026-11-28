import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams, MappingBody } from "@/schemas/api";

// POST /api/uploads/[id]/mapping — 대화 속 이름 ↔ 팀원 연결. memberId: null은 "미연결"(추측해서 붙이지 않음)
// 5단계: 업로드의 팀을 조회해 구성원 확인 후 저장.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/mapping">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  await parseJson(req, MappingBody);
  throw notFound("업로드");
});

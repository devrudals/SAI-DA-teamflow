import type { NextRequest } from "next/server";
import { handle, notFound } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams, LetterSendBody } from "@/schemas/api";

// POST /api/letters/[id]/send — 보낸 사람이 승인(confirm: true)한 순화본만 받는 사람 편지함으로 보낸다(9단계).
// 5단계: 편지를 조회해 보낸 사람 본인인지 확인. 읽음 여부는 저장하지 않는다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]/send">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  await parseJson(req, LetterSendBody);
  throw notFound("편지 초안");
});

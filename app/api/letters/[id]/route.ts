import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { editDraft, getDraft } from "@/lib/letters/service";
import { IdParams, LetterEditBody } from "@/schemas/api";

// GET /api/letters/[id] — 내 편지(원문 포함). 보낸 사람만, 다른 사람이면 404.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  return ok(await getDraft(user, id));
});

// PATCH /api/letters/[id] — 초안 고치기(순화본 직접 고치기, 받는 사람·익명 바꾸기). 보낸 사람만, 초안일 때만.
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, LetterEditBody);
  return ok(await editDraft(user, id, body), body.softened !== undefined ? "고친 순화본을 저장했어요." : "받는 사람·익명 설정을 바꿨어요.");
});

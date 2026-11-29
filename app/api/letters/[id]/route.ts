import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { editSoftened, getDraft } from "@/lib/letters/service";
import { IdParams, LetterEditBody } from "@/schemas/api";

// GET /api/letters/[id] — 내 편지(원문 포함). 보낸 사람만, 다른 사람이면 404.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  return ok(await getDraft(user, id));
});

// PATCH /api/letters/[id] — 순화본 직접 고치기(초안일 때만)
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const { softened } = await parseJson(req, LetterEditBody);
  return ok(await editSoftened(user, id, softened), "고친 순화본을 저장했어요.");
});

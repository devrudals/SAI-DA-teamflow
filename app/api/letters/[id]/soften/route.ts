import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { resoften } from "@/lib/letters/service";
import { IdParams, ResoftenBody } from "@/schemas/api";

// POST /api/letters/[id]/soften — 다시 다듬기(같은 원문으로 AI를 다시 부름). 본문 { tone }으로 말투를 바꿀 수 있다(없으면 부드럽게).
// 실패하면 이유만 돌려준다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]/soften">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const { tone } = req.headers.get("content-type")?.includes("application/json") ? await parseJson(req, ResoftenBody) : { tone: "soft" as const };
  return ok(await resoften(user, id, undefined, tone), "다시 다듬어 봤어요.");
});

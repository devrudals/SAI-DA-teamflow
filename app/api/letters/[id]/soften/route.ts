import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { resoften } from "@/lib/letters/service";
import { IdParams } from "@/schemas/api";

// POST /api/letters/[id]/soften — 다시 다듬기(같은 원문으로 AI를 다시 부름). 실패하면 이유만 돌려준다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]/soften">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  return ok(await resoften(user, id), "다시 다듬어 봤어요.");
});

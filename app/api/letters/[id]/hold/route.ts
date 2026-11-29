import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { hold } from "@/lib/letters/service";
import { IdParams } from "@/schemas/api";

// POST /api/letters/[id]/hold — 보내지 않기
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]/hold">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  return ok(await hold(user, id), "편지를 보내지 않았어요. 아무에게도 전달되지 않아요.");
});

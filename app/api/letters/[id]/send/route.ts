import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { send } from "@/lib/letters/service";
import { IdParams, LetterSendBody } from "@/schemas/api";

// POST /api/letters/[id]/send — 보낸 사람이 승인(confirm: true)한 순화본만 받는 사람 편지함으로 보낸다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/letters/[id]/send">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, LetterSendBody);
  const r = await send(user, id, { softened: body.softened, riskAcknowledged: body.riskAcknowledged });
  return ok(r, r.toTeam ? "팀 전체 편지함에 '사이다' 이름으로 전했어요." : "받는 사람 편지함에 '사이다' 이름으로 전했어요.");
});

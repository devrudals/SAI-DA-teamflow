import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { IdParams, JoinTeamBody } from "@/schemas/api";

// POST /api/teams/[id]/join — 초대 코드로 팀 들어가기. 아직 구성원이 아니므로 구성원 확인 대신 초대 코드를 검증한다(5단계).
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/join">) => {
  await requireUser(req);
  parseParams(await ctx.params, IdParams);
  await parseJson(req, JoinTeamBody);
  return notImplemented("팀 들어가기", "5단계");
});

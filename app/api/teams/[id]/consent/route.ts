import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { ConsentBody, IdParams } from "@/schemas/api";

// POST /api/teams/[id]/consent — 내 대화 분석 동의·철회(본인 것만)
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/consent">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  await parseJson(req, ConsentBody);
  return notImplemented("분석 동의 저장", "5단계");
});

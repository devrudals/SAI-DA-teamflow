import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { analysisConsent } from "@/lib/uploads";
import { ConsentBody, IdParams } from "@/schemas/api";

// POST /api/teams/[id]/consent — 내 대화 분석 동의·철회(본인 것만 바꿀 수 있음)
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/consent">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const { consent } = await parseJson(req, ConsentBody);
  await db()`
    UPDATE team_members SET consented_at = ${consent ? new Date().toISOString() : null}
    WHERE team_id = ${id} AND user_id = ${user.id}`;
  return ok({ consented: consent, team: await analysisConsent(id) }, consent ? "대화 분석에 동의했어요." : "대화 분석 동의를 철회했어요.");
});

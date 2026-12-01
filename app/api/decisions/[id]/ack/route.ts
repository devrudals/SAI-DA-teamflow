import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { ackDecision } from "@/lib/board/edit";
import { db } from "@/lib/db";
import { IdParams } from "@/schemas/api";

// POST   /api/decisions/[id]/ack — 바뀐 결정에 [확인했어요](본인이 직접 누른 것만 저장, 설계 §6.7·§10.2)
// DELETE /api/decisions/[id]/ack — 내 확인 취소
// 응답은 "N명 중 M명"과 내가 눌렀는지만. 누가 눌렀는지·안 눌렀는지는 어떤 API로도 돌려주지 않는다. 확인은 동의가 아니다.
async function run(req: NextRequest, ctx: RouteContext<"/api/decisions/[id]/ack">, on: boolean) {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const [d] = await db()`SELECT team_id FROM decisions WHERE id = ${id}`;
  if (!d) throw notFound("바뀐 결정");
  await requireTeamMember(user, d.team_id as string);
  return ok(await ackDecision(d.team_id as string, id, user.id, on), on ? "확인했어요. 확인은 동의가 아니에요." : "확인을 취소했어요.");
}
export const POST = handle((req: NextRequest, ctx: RouteContext<"/api/decisions/[id]/ack">) => run(req, ctx, true));
export const DELETE = handle((req: NextRequest, ctx: RouteContext<"/api/decisions/[id]/ack">) => run(req, ctx, false));

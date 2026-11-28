import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams, parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { DecisionsQuery, IdParams } from "@/schemas/api";

// GET /api/teams/[id]/decisions?kind=&from=&to= — 결정·미결정 사항(5·8단계에서 DB 조회)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/decisions">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  parseQuery(req, DecisionsQuery);
  return ok({ items: [] }, "아직 저장된 결정 사항이 없어요.");
});

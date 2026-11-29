import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams, parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { DecisionsQuery, IdParams } from "@/schemas/api";

// GET /api/teams/[id]/decisions?kind=&from=&to= — 승인된 결정·미결정 사항
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/decisions">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const q = parseQuery(req, DecisionsQuery);
  const rows = await db()`
    SELECT id, content, kind, evidence_message_ids, created_at FROM decisions
    WHERE team_id = ${id}
      AND (${q.kind ?? null}::text IS NULL OR kind = ${q.kind ?? null})
      AND (${q.from ?? null}::date IS NULL OR created_at >= ${q.from ?? null}::date)
      AND (${q.to ?? null}::date IS NULL OR created_at < ${q.to ?? null}::date + 1)
    ORDER BY created_at DESC`;
  const items = rows.map((r) => ({ id: r.id, content: r.content, kind: r.kind, evidenceMessageIds: r.evidence_message_ids, createdAt: r.created_at }));
  return ok({ items }, items.length ? "" : "아직 승인된 결정 사항이 없어요.");
});

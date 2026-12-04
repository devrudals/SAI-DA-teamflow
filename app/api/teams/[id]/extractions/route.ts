import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { canDecideExtraction, canDecideProposal, quickEligible, quickEligibleProposal } from "@/lib/analysis/decide";
import type { CompareResult } from "@/lib/analysis/compare";
import { IdParams } from "@/schemas/api";

// GET /api/teams/[id]/extractions — 반영 대기 후보(새 업무·결정·미결정·쟁점)와 기존 업무 변경 제안. 근거 메시지·가장 비슷한 기존 업무 포함.
// canDecide = 내가 결정할 수 있는지(팀장 또는 그 업무의 담당자), quick = [한 번에 반영]에 넣을 수 있는지(겹침·빈칸 없음)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/extractions">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const me = await requireTeamMember(user, id);
  const actor = { id: user.id, role: me.role };
  const sql = db();
  const ex = await sql`
    SELECT id, upload_id, kind, content, evidence_message_ids, created_at FROM extractions
    WHERE team_id = ${id} AND status = 'pending' AND kind IN ('task', 'decision', 'undecided', 'issue') ORDER BY created_at, id`;
  const pr = await sql`
    SELECT p.id, p.task_id, t.title AS task_title, t.assignee_user_id, u.nickname AS assignee_name, to_char(t.due, 'YYYY-MM-DD') AS due, t.status, t.requirements,
           p.before, p.after, p.reason, p.evidence_message_ids, p.created_at
    FROM proposals p JOIN tasks t ON t.id = p.task_id LEFT JOIN users u ON u.id = t.assignee_user_id
    WHERE p.team_id = ${id} AND p.status = 'pending' AND t.reverted_at IS NULL ORDER BY p.created_at`;
  const ids = [...new Set([...ex, ...pr].flatMap((r) => r.evidence_message_ids as string[]))];
  const msgs = ids.length
    ? await sql`SELECT id, sent_at, sender_name, content, upload_id FROM chat_messages WHERE team_id = ${id} AND id = ANY(${ids})`
    : [];
  const byId = new Map(msgs.map((m) => [m.id as string, { id: m.id, sentAt: new Date(m.sent_at as string).toISOString(), sender: (m.sender_name as string) || "회의록·문서", text: m.content, uploadId: m.upload_id }]));
  const evidence = (list: string[]) => list.map((x) => byId.get(x)).filter(Boolean);
  return ok({
    extractions: ex.map((r) => {
      const c = r.content as Record<string, unknown>;
      const best = (c.compare as CompareResult | undefined)?.bestMatch;
      return {
        id: r.id, uploadId: r.upload_id, kind: r.kind, content: c, evidence: evidence(r.evidence_message_ids as string[]),
        canDecide: canDecideExtraction(r.kind as string, c, actor, best?.possibleDuplicate ? best.assigneeId : undefined),
        quick: quickEligible(r.kind as string, c),
      };
    }),
    proposals: pr.map((r) => ({
      id: r.id, taskId: r.task_id, taskTitle: r.task_title, current: { assigneeUserId: r.assignee_user_id, assigneeName: r.assignee_name, due: r.due, status: r.status, requirements: r.requirements },
      before: r.before, after: r.after, reason: r.reason, evidence: evidence(r.evidence_message_ids as string[]),
      canDecide: canDecideProposal(r.after as never, (r.assignee_user_id as string | null) ?? null, actor),
      quick: quickEligibleProposal(r.after as never),
    })),
  });
});

import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams } from "@/schemas/api";

// GET /api/teams/[id]/extractions — 승인을 기다리는 AI 후보와 변경 제안(근거 메시지 포함)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/extractions">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const me = await requireTeamMember(user, id);
  const sql = db();
  const ex = await sql`
    SELECT id, kind, content, evidence_message_ids, created_at FROM extractions
    WHERE team_id = ${id} AND status = 'pending' ORDER BY created_at, id`;
  const pr = await sql`
    SELECT p.id, p.task_id, t.title AS task_title, t.assignee_user_id, p.before, p.after, p.reason, p.evidence_message_ids, p.created_at
    FROM proposals p JOIN tasks t ON t.id = p.task_id
    WHERE p.team_id = ${id} AND p.status = 'pending' ORDER BY p.created_at`;
  const ids = [...new Set([...ex, ...pr].flatMap((r) => r.evidence_message_ids as string[]))];
  const msgs = ids.length
    ? await sql`SELECT id, sent_at, sender_name, content, upload_id FROM chat_messages WHERE team_id = ${id} AND id = ANY(${ids})`
    : [];
  const byId = new Map(msgs.map((m) => [m.id as string, { id: m.id, sentAt: m.sent_at, sender: m.sender_name, text: m.content, uploadId: m.upload_id }]));
  const evidence = (list: string[]) => list.map((x) => byId.get(x)).filter(Boolean);
  // 내가 결정할 수 있는지: 팀장이거나, 업무 후보·제안의 담당자가 나일 때
  return ok({
    extractions: ex.map((r) => {
      const c = r.content as Record<string, unknown>;
      return { id: r.id, kind: r.kind, content: c, evidence: evidence(r.evidence_message_ids as string[]), canDecide: me.role === "leader" || (r.kind === "task" && c.assigneeUserId === user.id) };
    }),
    proposals: pr.map((r) => ({
      id: r.id, taskId: r.task_id, taskTitle: r.task_title, before: r.before, after: r.after, reason: r.reason,
      evidence: evidence(r.evidence_message_ids as string[]), canDecide: me.role === "leader" || r.assignee_user_id === user.id,
    })),
  });
});

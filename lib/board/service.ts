import "server-only";
import { db } from "@/lib/db";
import type { Board, BoardDecision, BoardTask, Clarification, EvidenceMsg, PersonRef, Topic } from "@/lib/model/board";

// 팀 현황 한 번에 읽기(팀원 모두가 보는 정보만). 되돌린 항목(reverted_at)과 합쳐진 주제는 빼고,
// 'AI 정리'는 origin ai + 사람이 고치지 않음(edited_by 없음)으로 판단한다. 개인 요청·리마인드·편지는 넣지 않는다.
export async function loadBoard(teamId: string, me: { id: string; role: "leader" | "member" }): Promise<Board> {
  const sql = db();
  const [[team], members, tasks, decisions, notices, topics, notes, clars] = await Promise.all([
    sql`SELECT name, (SELECT max(created_at) FROM uploads WHERE team_id = ${teamId} AND reverted_at IS NULL) AS last_upload_at FROM teams WHERE id = ${teamId}`,
    sql`SELECT tm.user_id, u.nickname, tm.role, tm.consented_at FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = ${teamId} ORDER BY tm.joined_at`,
    sql`SELECT t.id, t.title, t.assignee_user_id, u.nickname AS assignee_name, to_char(t.due, 'YYYY-MM-DD') AS due, t.due_computed, t.status,
               t.evidence_message_ids, t.done_evidence_message_ids, t.origin, t.upload_id, t.topic_id, t.assigned_by, ab.nickname AS assigned_by_name,
               t.edited_by, eb.nickname AS edited_by_name, t.edited_at, t.created_at
        FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN users ab ON ab.id = t.assigned_by LEFT JOIN users eb ON eb.id = t.edited_by
        WHERE t.team_id = ${teamId} AND t.reverted_at IS NULL ORDER BY t.due NULLS LAST, t.created_at`,
    sql`SELECT d.id, d.content, d.kind, d.evidence_message_ids, d.supersedes_id, d.origin, d.upload_id, d.topic_id, d.edited_by, eb.nickname AS edited_by_name, d.edited_at, d.created_at
        FROM decisions d LEFT JOIN users eb ON eb.id = d.edited_by WHERE d.team_id = ${teamId} AND d.reverted_at IS NULL ORDER BY d.created_at DESC`,
    sql`SELECT n.id, n.kind, n.title, n.body, n.created_at, n.notice_key, u.nickname AS author
        FROM notices n LEFT JOIN users u ON u.id = n.created_by WHERE n.team_id = ${teamId} ORDER BY n.created_at DESC LIMIT 30`,
    sql`SELECT p.id, p.title, p.origin, p.upload_id, p.edited_by, eb.nickname AS edited_by_name, p.edited_at, p.created_at
        FROM topics p LEFT JOIN users eb ON eb.id = p.edited_by WHERE p.team_id = ${teamId} AND p.reverted_at IS NULL AND p.merged_into IS NULL ORDER BY p.created_at`,
    sql`SELECT id, topic_id, content, evidence_message_ids, created_at FROM topic_notes WHERE team_id = ${teamId} AND reverted_at IS NULL ORDER BY created_at`,
    sql`SELECT c.id, c.upload_id, c.task_id, t.title AS task_title, c.field, c.reason, c.options, c.ask_in_chat, c.status, c.answered_at, ab.nickname AS answered_by_name, c.answered_by, t.evidence_message_ids
        FROM clarifications c JOIN tasks t ON t.id = c.task_id LEFT JOIN users ab ON ab.id = c.answered_by
        WHERE c.team_id = ${teamId} AND c.status = 'open' AND t.reverted_at IS NULL ORDER BY c.created_at`,
  ]);

  // 근거 메시지는 같은 팀 대화 기록에서만 찾는다
  const ids = [...new Set([...tasks, ...decisions, ...notes].flatMap((r) => [...(r.evidence_message_ids as string[]), ...((r.done_evidence_message_ids as string[] | undefined) ?? [])]))];
  const msgs = ids.length
    ? await sql`SELECT id, sent_at, sender_name, content FROM chat_messages WHERE team_id = ${teamId} AND id = ANY(${ids}::uuid[])`
    : [];
  const byId = new Map<string, EvidenceMsg>(msgs.map((m) => [m.id, { messageId: m.id, sentAt: new Date(m.sent_at).toISOString(), sender: m.sender_name || "회의록·문서", text: m.content }]));
  const evidence = (list: string[]) => list.map((id) => byId.get(id)).filter((x): x is EvidenceMsg => !!x);
  const person = (id: string | null, name: string | null): PersonRef | null => (id ? { userId: id, name: name ?? "닉네임 없음" } : null);
  const prov = (r: Record<string, unknown>) => ({
    origin: (r.origin as "ai" | "human") ?? "human",
    uploadId: (r.upload_id as string | null) ?? null,
    editedBy: person(r.edited_by as string | null, r.edited_by_name as string | null),
    editedAt: r.edited_at ? new Date(r.edited_at as string).toISOString() : null,
  });
  const notesBy = new Map<string | null, typeof notes>();
  for (const n of notes) notesBy.set(n.topic_id ?? null, [...(notesBy.get(n.topic_id ?? null) ?? []), n]);

  return {
    teamId,
    teamName: team.name,
    myRole: me.role,
    lastUploadAt: team.last_upload_at ? new Date(team.last_upload_at).toISOString() : null,
    members: members.map((r) => ({ userId: r.user_id, name: r.nickname ?? null, role: r.role, isMe: r.user_id === me.id, consented: !!r.consented_at })),
    topics: topics.map((r): Topic => {
      const ns = notesBy.get(r.id) ?? [];
      const list = ns.map((n) => ({ id: n.id as string, content: n.content as string, at: new Date(n.created_at).toISOString(), evidence: evidence(n.evidence_message_ids) }));
      return { ...prov(r), id: r.id, title: r.title, discussion: ns.map((n) => n.content).join(" → "), notes: list, evidence: evidence(ns.flatMap((n) => n.evidence_message_ids)), createdAt: new Date(r.created_at).toISOString() };
    }),
    tasks: tasks.map((r): BoardTask => ({
      ...prov(r),
      id: r.id,
      topicId: r.topic_id ?? null,
      title: r.title,
      assignee: person(r.assignee_user_id, r.assignee_name),
      assignedBy: r.assigned_by && r.assigned_by !== r.assignee_user_id ? person(r.assigned_by, r.assigned_by_name) : null,
      due: r.due ?? null,
      dueComputed: r.due_computed,
      status: r.status,
      evidence: evidence(r.evidence_message_ids),
      doneEvidence: evidence(r.done_evidence_message_ids ?? []),
      createdAt: new Date(r.created_at).toISOString(),
    })),
    decisions: decisions.map((r): BoardDecision => ({
      ...prov(r),
      id: r.id,
      topicId: r.topic_id ?? null,
      content: r.content,
      kind: r.kind,
      supersedesId: r.supersedes_id ?? null,
      evidence: evidence(r.evidence_message_ids),
      createdAt: new Date(r.created_at).toISOString(),
    })),
    clarifications: clars.map((r): Clarification => ({
      id: r.id, uploadId: r.upload_id ?? null, taskId: r.task_id, taskTitle: r.task_title, field: r.field, reason: r.reason,
      options: (r.options as Clarification["options"]) ?? [], evidence: evidence(r.evidence_message_ids), askInChat: r.ask_in_chat, status: r.status,
      answeredBy: person(r.answered_by, r.answered_by_name), answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null,
    })),
    notices: notices.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: new Date(r.created_at).toISOString(), author: r.author ?? (r.notice_key ? "사이다" : "탈퇴한 팀원") })),
  };
}

import "server-only";
import { db } from "@/lib/db";
import type { Board, BoardDecision, BoardTask, EvidenceMsg } from "@/lib/model/board";

// 팀 현황 한 번에 읽기(팀원 모두가 보는 정보만). 14- 리디자인 R1: 지금 있는 표(tasks·decisions·notices)를 새 타입으로 옮긴다.
// 주제·확인 필요·바뀐 기록은 R3에서 표를 만든 뒤 채운다(그 전까지 빈 목록).
export async function loadBoard(teamId: string, me: { id: string; role: "leader" | "member" }): Promise<Board> {
  const sql = db();
  const [[team], members, tasks, decisions, notices] = await Promise.all([
    sql`SELECT name, (SELECT max(created_at) FROM uploads WHERE team_id = ${teamId}) AS last_upload_at FROM teams WHERE id = ${teamId}`,
    sql`SELECT tm.user_id, u.nickname, tm.role, tm.consented_at FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = ${teamId} ORDER BY tm.joined_at`,
    sql`SELECT t.id, t.title, t.assignee_user_id, u.nickname AS assignee_name, to_char(t.due, 'YYYY-MM-DD') AS due, t.due_computed, t.status,
               t.evidence_message_ids, t.source_extraction_id, t.created_at
        FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
        WHERE t.team_id = ${teamId} ORDER BY t.due NULLS LAST, t.created_at`,
    sql`SELECT id, content, kind, evidence_message_ids, source_extraction_id, created_at FROM decisions WHERE team_id = ${teamId} ORDER BY created_at DESC`,
    sql`SELECT n.id, n.kind, n.title, n.body, n.created_at, n.notice_key, u.nickname AS author
        FROM notices n LEFT JOIN users u ON u.id = n.created_by WHERE n.team_id = ${teamId} ORDER BY n.created_at DESC LIMIT 30`,
  ]);

  // 근거 메시지는 같은 팀 대화 기록에서만 찾는다
  const ids = [...new Set([...tasks, ...decisions].flatMap((r) => r.evidence_message_ids as string[]))];
  const msgs = ids.length
    ? await sql`SELECT id, sent_at, sender_name, content FROM chat_messages WHERE team_id = ${teamId} AND id = ANY(${ids}::uuid[])`
    : [];
  const byId = new Map<string, EvidenceMsg>(msgs.map((m) => [m.id, { messageId: m.id, sentAt: new Date(m.sent_at).toISOString(), sender: m.sender_name, text: m.content }]));
  const evidence = (list: string[]) => list.map((id) => byId.get(id)).filter((x): x is EvidenceMsg => !!x);
  const prov = (r: Record<string, unknown>) => ({ origin: (r.source_extraction_id ? "ai" : "human") as "ai" | "human", uploadId: null, editedBy: null, editedAt: null });

  return {
    teamId,
    teamName: team.name,
    myRole: me.role,
    lastUploadAt: team.last_upload_at ? new Date(team.last_upload_at).toISOString() : null,
    members: members.map((r) => ({ userId: r.user_id, name: r.nickname ?? null, role: r.role, isMe: r.user_id === me.id, consented: !!r.consented_at })),
    topics: [],
    tasks: tasks.map((r): BoardTask => ({
      ...prov(r),
      id: r.id,
      topicId: null,
      title: r.title,
      assignee: r.assignee_user_id ? { userId: r.assignee_user_id, name: r.assignee_name ?? "닉네임 없음" } : null,
      assignedBy: null,
      due: r.due ?? null,
      dueComputed: r.due_computed,
      status: r.status,
      evidence: evidence(r.evidence_message_ids),
      doneEvidence: [],
      createdAt: new Date(r.created_at).toISOString(),
    })),
    decisions: decisions.map((r): BoardDecision => ({
      ...prov(r),
      id: r.id,
      topicId: null,
      content: r.content,
      kind: r.kind,
      evidence: evidence(r.evidence_message_ids),
      createdAt: new Date(r.created_at).toISOString(),
    })),
    clarifications: [],
    notices: notices.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: new Date(r.created_at).toISOString(), author: r.author ?? (r.notice_key ? "사이다" : "탈퇴한 팀원") })),
  };
}

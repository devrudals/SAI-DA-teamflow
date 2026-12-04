import "server-only";
import { db } from "@/lib/db";
import type { Board, BoardDecision, BoardTask, Clarification, DecisionAck, EvidenceMsg, PersonRef, Topic } from "@/lib/model/board";
import { extractResources } from "@/lib/model/team-view";
import { submissionState, type SubmissionRow } from "@/lib/model/submission";

// 팀 현황 한 번에 읽기(팀원 모두가 보는 정보만). 되돌린 항목(reverted_at)과 합쳐진 주제는 빼고,
// 'AI 정리'는 origin ai + 사람이 고치지 않음(edited_by 없음)으로 판단한다. 개인 요청·리마인드·편지는 넣지 않는다.
// P4: since = 바뀐 곳 강조 기준(브리핑이 읽은 내 마지막 방문 시각). 없으면 내 last_seen_at(본인 것만 읽음, 응답에는 기준 시각만).
export async function loadBoard(teamId: string, me: { id: string; role: "leader" | "member" }, opts: { since?: string | null } = {}): Promise<Board> {
  const sql = db();
  const [[team], members, tasks, decisions, notices, topics, notes, clars, merged, [mine]] = await Promise.all([
    sql`SELECT name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date,
               (SELECT max(created_at) FROM uploads WHERE team_id = ${teamId} AND reverted_at IS NULL) AS last_upload_at FROM teams WHERE id = ${teamId}`,
    sql`SELECT tm.user_id, u.nickname, tm.role, tm.consented_at FROM team_members tm JOIN users u ON u.id = tm.user_id WHERE tm.team_id = ${teamId} ORDER BY tm.joined_at`,
    sql`SELECT t.id, t.title, t.assignee_user_id, u.nickname AS assignee_name, to_char(t.due, 'YYYY-MM-DD') AS due, t.due_computed, t.status,
               t.evidence_message_ids, t.done_evidence_message_ids, t.assignee_alias, t.origin, t.upload_id, t.topic_id, t.assigned_by, ab.nickname AS assigned_by_name,
               t.edited_by, eb.nickname AS edited_by_name, t.edited_at, t.created_at, t.requirements, x.decided_by AS approved_by, ap.nickname AS approved_by_name
        FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id LEFT JOIN users ab ON ab.id = t.assigned_by LEFT JOIN users eb ON eb.id = t.edited_by
             LEFT JOIN extractions x ON x.id = t.source_extraction_id AND x.status = 'approved' LEFT JOIN users ap ON ap.id = x.decided_by
        WHERE t.team_id = ${teamId} AND t.reverted_at IS NULL ORDER BY t.due NULLS LAST, t.created_at`,
    sql`SELECT d.id, d.content, d.kind, d.evidence_message_ids, d.supersedes_id, d.origin, d.upload_id, d.topic_id, d.edited_by, eb.nickname AS edited_by_name, d.edited_at, d.created_at,
               x.decided_by AS approved_by, ap.nickname AS approved_by_name
        FROM decisions d LEFT JOIN users eb ON eb.id = d.edited_by
             LEFT JOIN extractions x ON x.id = d.source_extraction_id AND x.status = 'approved' LEFT JOIN users ap ON ap.id = x.decided_by WHERE d.team_id = ${teamId} AND d.reverted_at IS NULL ORDER BY d.created_at DESC`,
    sql`SELECT n.id, n.kind, n.title, n.body, n.created_at, n.notice_key, u.nickname AS author
        FROM notices n LEFT JOIN users u ON u.id = n.created_by WHERE n.team_id = ${teamId} ORDER BY n.created_at DESC LIMIT 30`,
    sql`SELECT p.id, p.title, p.origin, p.upload_id, p.edited_by, eb.nickname AS edited_by_name, p.edited_at, p.created_at
        FROM topics p LEFT JOIN users eb ON eb.id = p.edited_by WHERE p.team_id = ${teamId} AND p.reverted_at IS NULL AND p.merged_into IS NULL ORDER BY p.created_at`,
    sql`SELECT id, topic_id, content, evidence_message_ids, created_at FROM topic_notes WHERE team_id = ${teamId} AND reverted_at IS NULL ORDER BY created_at`,
    sql`SELECT c.id, c.upload_id, c.task_id, t.title AS task_title, c.field, c.reason, c.options, c.ask_in_chat, c.status, c.answered_at, ab.nickname AS answered_by_name, c.answered_by, t.evidence_message_ids
        FROM clarifications c JOIN tasks t ON t.id = c.task_id LEFT JOIN users ab ON ab.id = c.answered_by
        WHERE c.team_id = ${teamId} AND c.status = 'open' AND t.reverted_at IS NULL ORDER BY c.created_at`,
    sql`SELECT id, merged_into FROM topics WHERE team_id = ${teamId} AND reverted_at IS NULL AND merged_into IS NOT NULL`,
    sql`SELECT last_seen_at FROM team_members WHERE team_id = ${teamId} AND user_id = ${me.id}`,
  ]);
  // 합친 주제(merged_into)의 항목은 합친 곳으로 모아 보인다(행은 옮기지 않으므로 합치기를 되돌리면 그대로 돌아감)
  const mergeTo = new Map<string, string>(merged.map((r) => [r.id as string, r.merged_into as string]));
  const live = new Set(topics.map((r) => r.id as string));
  const topicOf = (id: string | null): string | null => {
    let cur = id;
    for (let i = 0; cur && i < 10 && !live.has(cur); i++) cur = mergeTo.get(cur) ?? null;
    return cur && live.has(cur) ? cur : id && !mergeTo.has(id) ? id : null;
  };
  for (const r of [...tasks, ...decisions, ...notes]) r.topic_id = topicOf((r.topic_id as string | null) ?? null);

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
    approvedBy: person((r.approved_by as string | null) ?? null, (r.approved_by_name as string | null) ?? null),
  });
  // 바뀐 결정 확인: 팀에는 "N명 중 M명"만, 누가 눌렀는지는 본인 것만
  const changedIds = decisions.filter((d) => d.supersedes_id).map((d) => d.id as string);
  const ackRows = changedIds.length
    ? await sql`SELECT decision_id, count(*)::int AS n, bool_or(user_id = ${me.id}) AS mine FROM decision_acks WHERE team_id = ${teamId} AND decision_id = ANY(${changedIds}::uuid[]) GROUP BY decision_id`
    : [];
  const acks: Record<string, DecisionAck> = {};
  for (const id of changedIds) {
    const a = ackRows.find((r) => r.decision_id === id);
    acks[id] = { total: members.length, acked: a ? Number(a.n) : 0, mine: !!a?.mine };
  }
  // 바뀐 곳 강조: 기준 시각 이후 다른 사람·AI가 만들거나 바꾼 항목(내가 한 변경은 뺌, 브리핑과 같은 기준)
  const since = opts.since ?? (mine?.last_seen_at ? new Date(mine.last_seen_at as string).toISOString() : null);
  let changed: string[] = [];
  if (since) {
    const rows = await sql`
      SELECT DISTINCT entity, entity_id FROM change_log
      WHERE team_id = ${teamId} AND created_at > ${since} AND entity IN ('topic', 'topic_note', 'task', 'decision') AND actor_user_id IS DISTINCT FROM ${me.id}::uuid
      UNION SELECT 'notice', id FROM notices WHERE team_id = ${teamId} AND created_at > ${since} AND created_by IS DISTINCT FROM ${me.id}::uuid
      LIMIT 500`;
    changed = rows.map((r) => `${r.entity}:${r.entity_id}`);
  }
  // 대화 속 자료: 링크·파일 이름이 들어 있는 메시지(되돌린 파일의 메시지는 뺌). 파일 자체는 저장하지 않는다
  const resMsgs = await sql`
    SELECT m.id, m.sent_at, m.sender_name, m.content FROM chat_messages m LEFT JOIN uploads u ON u.id = m.upload_id
    WHERE m.team_id = ${teamId} AND u.reverted_at IS NULL AND m.is_system = false
      AND (m.content ~* 'https?://' OR m.content ~* '[.](pdf|pptx?|docx?|xlsx?|hwpx?|zip|png|jpe?g|gif|key|csv|txt|md|mp4|mov|psd|fig|ai)([^[:alnum:]]|$)')
    ORDER BY m.sent_at DESC LIMIT 200`;
  const resources = extractResources(resMsgs.map((m) => ({ id: m.id as string, sentAt: new Date(m.sent_at).toISOString(), sender: (m.sender_name as string) || "회의록·문서", text: m.content as string })));

  // 연결 안 된 대화 속 이름(이름만), 되돌릴 수 있는 정리 실행, 다시 정리할 수 있는 업로드, 반영 대기 수(P8: 승인 전 후보는 현황에 넣지 않고 개수만)
  const [unlinked, runs, ups, [pend], subs, [acked]] = await Promise.all([
    sql`SELECT DISTINCT m.sender_name AS name FROM chat_messages m WHERE m.team_id = ${teamId} AND NOT m.is_system AND m.sender_name <> ''
          AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = ${teamId} AND m.sender_name = ANY(tm.aliases)) ORDER BY 1 LIMIT 30`,
    sql`SELECT id, kind, created_at, summary FROM ai_runs WHERE team_id = ${teamId} AND reverted_at IS NULL ORDER BY created_at DESC LIMIT 3`,
    sql`SELECT u.id, u.created_at, u.format, (SELECT count(*) FROM chat_messages c WHERE c.upload_id = u.id AND NOT c.is_system)::int AS messages
          FROM uploads u WHERE u.team_id = ${teamId} AND u.reverted_at IS NULL AND u.reanalysis_of IS NULL ORDER BY u.created_at DESC LIMIT 10`,
    sql`SELECT (SELECT count(*) FROM extractions WHERE team_id = ${teamId} AND status = 'pending' AND kind IN ('task', 'decision', 'undecided', 'issue'))::int
             + (SELECT count(*) FROM proposals p JOIN tasks t ON t.id = p.task_id WHERE p.team_id = ${teamId} AND p.status = 'pending' AND t.reverted_at IS NULL)::int AS n`,
    sql`SELECT s.task_id, s.submitted_by, s.submitted_at, s.late_minutes FROM task_submissions s JOIN tasks t ON t.id = s.task_id
        WHERE s.team_id = ${teamId} AND t.reverted_at IS NULL ORDER BY s.submitted_at DESC`,
    // 결정 확인 수는 본인 것만(P4 원칙: 누가 눌렀는지는 본인에게만)
    sql`SELECT count(*)::int AS n FROM decision_acks a JOIN decisions d ON d.id = a.decision_id WHERE a.team_id = ${teamId} AND a.user_id = ${me.id} AND d.reverted_at IS NULL`,
  ]);
  // 참여 기록(P10, 행동 기준): 팀원마다 결과물을 낸 업무 수(정시·지각). 다시 낸 것은 업무 하나로, 마감 안에 한 번이라도 냈으면 정시
  const submittedBy = new Map<string, Map<string, boolean>>(); // 낸 사람 → 업무 → 정시 여부
  for (const r of subs) {
    if (!r.submitted_by) continue;
    const m = submittedBy.get(r.submitted_by as string) ?? new Map<string, boolean>();
    m.set(r.task_id as string, (m.get(r.task_id as string) ?? false) || r.late_minutes === 0);
    submittedBy.set(r.submitted_by as string, m);
  }
  const participation: Record<string, { onTime: number; late: number }> = {};
  for (const [uid, m] of submittedBy) participation[uid] = { onTime: [...m.values()].filter(Boolean).length, late: [...m.values()].filter((x) => !x).length };
  // 결과물 제출 상태(P9): 진행 상태와 따로. 이력은 역 상세에서 따로 불러온다
  const subsBy = new Map<string, SubmissionRow[]>();
  for (const r of subs) subsBy.set(r.task_id as string, [...(subsBy.get(r.task_id as string) ?? []), { submittedAt: new Date(r.submitted_at as string).toISOString(), lateMinutes: r.late_minutes as number }]);
  const now = new Date();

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
      assigneeAlias: r.assignee_user_id ? null : ((r.assignee_alias as string | null) ?? null),
      assignedBy: r.assigned_by && r.assigned_by !== r.assignee_user_id ? person(r.assigned_by, r.assigned_by_name) : null,
      due: r.due ?? null,
      dueComputed: r.due_computed,
      status: r.status,
      evidence: evidence(r.evidence_message_ids),
      doneEvidence: evidence(r.done_evidence_message_ids ?? []),
      requirements: (r.requirements as string | null) ?? null,
      submission: { state: submissionState(r.due ?? null, subsBy.get(r.id) ?? [], now), count: subsBy.get(r.id)?.length ?? 0, latestAt: subsBy.get(r.id)?.[0]?.submittedAt ?? null },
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
    period: { start: team.start_date ?? null, end: team.end_date ?? null },
    since,
    changed,
    acks,
    resources,
    unlinkedNames: unlinked.map((r) => r.name as string),
    runs: runs.map((r) => ({ id: r.id as string, kind: r.kind as "regroup" | "reanalyze", createdAt: new Date(r.created_at as string).toISOString(), summary: (r.summary as Record<string, number>) ?? {} })),
    pending: (pend?.n as number) ?? 0,
    participation,
    myAcks: (acked?.n as number) ?? 0,
    uploads: ups.filter((u) => (u.messages as number) > 0).map((u) => ({ id: u.id as string, createdAt: new Date(u.created_at as string).toISOString(), format: u.format as string, messages: u.messages as number })),
  };
}

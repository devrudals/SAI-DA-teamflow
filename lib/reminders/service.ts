import "server-only";
import { segmentMessages } from "@/lib/analysis/segments";
import { db } from "@/lib/db";
import { sendKakaoToMe } from "@/tools/sendKakaoToMe";
import { kstDate, participationTargets, segmentSummary, type SegMsg } from "./rules";

// 리마인드·참여 요청.
// - 팀 전체(팀 화면에서 모두 봄): 확정 업무 마감 D-1·당일 공지(notices)
// - 개인(본인만 봄): 내 업무 마감 리마인드, "(논의 후) 의견을 주세요!" 참여 요청(nudges) + 알림 동의 시 카톡
// 누가 참여 요청을 받았는지는 다른 팀원·팀장에게 보이지 않는다(nudges는 받는 사람으로만 조회). 횟수를 점수로 쓰지 않는다.
// Vercel Hobby Cron은 하루 1번(시 단위 정확도)이라, 참여 요청은 분석 직후에 만들고 Cron은 마감·밀린 카톡만 처리한다.

const MAX_NOTIFICATIONS_PER_RUN = 300;
const TIME_BUDGET_MS = 50_000;

async function trySend(userId: string, input: Parameters<typeof sendKakaoToMe>[1]) {
  try {
    return (await sendKakaoToMe(userId, input)).status;
  } catch {
    return "failed" as const; // 카톡 실패가 웹 편지함 전달을 막지 않음
  }
}

// 분석 직후: since 이후 분석된 메시지로 대화 묶음을 다시 만들고, 규칙에 맞는 묶음마다 참여 요청을 만든다.
export async function createParticipationNudges(teamId: string, since: Date): Promise<{ segments: number; created: number }> {
  const sql = db();
  const rows = await sql`
    SELECT id, sent_at, sender_name, member_user_id, content, is_system FROM chat_messages
    WHERE team_id = ${teamId} AND analyzed_at >= ${since.toISOString()} AND NOT is_system ORDER BY sent_at`;
  if (!rows.length) return { segments: 0, created: 0 };
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  const segs = segmentMessages(rows.map((r) => ({ id: r.id as string, sentAt: new Date(r.sent_at as string).toISOString(), senderName: r.sender_name as string, content: r.content as string, isSystem: false })));

  const cands = await sql`
    SELECT kind, content, evidence_message_ids FROM extractions WHERE team_id = ${teamId} AND created_at >= ${since.toISOString()}`;
  const mapped = await sql`
    SELECT tm.user_id, u.participation_requests_enabled FROM team_members tm JOIN users u ON u.id = tm.user_id
    WHERE tm.team_id = ${teamId} AND cardinality(tm.aliases) > 0`;
  const members = mapped.map((m) => ({ userId: m.user_id as string, requestsEnabled: m.participation_requests_enabled as boolean }));
  const today = kstDate();

  let created = 0;
  for (const s of segs) {
    const ids = new Set(s.messages.map((m) => m.id));
    const inSeg = cands.filter((c) => (c.evidence_message_ids as string[]).some((e) => ids.has(e)));
    const msgs: SegMsg[] = s.messages.map((m) => ({ id: m.id, senderName: m.senderName, content: m.content, memberUserId: (byId.get(m.id)?.member_user_id as string | null) ?? null }));
    const targets = participationTargets(msgs, inSeg.map((c) => c.kind as string), members);
    if (!targets.length) continue;
    const summary = segmentSummary(
      inSeg.map((c) => ({ kind: c.kind as string, text: String((c.content as Record<string, unknown>).summary ?? (c.content as Record<string, unknown>).content ?? (c.content as Record<string, unknown>).title ?? "") })).filter((c) => c.text),
      s.messages[0].sentAt,
      s.messages[s.messages.length - 1].sentAt,
    );
    for (const uid of targets) {
      // 사람당 하루 1회: 같은 날짜 키가 이미 있으면 만들지 않음(DB 유니크)
      const ins = await sql`
        INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, nudge_key)
        VALUES (${teamId}, ${uid}, 'opinion_request', ${summary}, ${`(논의 후) 의견을 주세요! '${summary}' 이야기에 아직 의견을 남기지 않았어요.`}, '/letters', ${`opinion_request:${today}`})
        ON CONFLICT DO NOTHING RETURNING id`;
      if (!ins.length) continue;
      created++;
      await trySend(uid, { title: "(논의 후) 의견을 주세요!", body: summary, linkPath: "/letters", kind: "nudge", targetId: ins[0].id as string });
    }
  }
  return { segments: segs.length, created };
}

export type DailyResult = { teams: number; notices: number; deadlineNudges: number; kakao: Record<string, number>; stoppedEarly: boolean };

// 하루 1번(Cron): 마감 D-1·당일 공지·개인 리마인드, 알림 금지 시간 때문에 못 보낸 카톡, 예약한 나에게 리마인드.
// 같은 공지·요청은 키로 막아 여러 번 실행해도 결과가 같다(멱등).
export async function runDailyReminders(opts: { teamIds?: string[]; now?: Date } = {}): Promise<DailyResult> {
  const sql = db();
  const started = Date.now();
  const now = opts.now ?? new Date();
  const today = kstDate(now);
  const tomorrow = kstDate(now, 1);
  const r: DailyResult = { teams: 0, notices: 0, deadlineNudges: 0, kakao: {}, stoppedEarly: false };
  let sent = 0;
  const count = (s: string) => {
    r.kakao[s] = (r.kakao[s] ?? 0) + 1;
    sent++;
  };
  const over = () => sent >= MAX_NOTIFICATIONS_PER_RUN || Date.now() - started > TIME_BUDGET_MS;

  const tasks = await sql`
    SELECT t.id, t.team_id, t.title, to_char(t.due, 'YYYY-MM-DD') AS due, t.assignee_user_id, u.nickname
    FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
    WHERE t.status <> 'done' AND t.reverted_at IS NULL AND t.due IN (${today}::date, ${tomorrow}::date)
      -- 결과물을 이미 냈으면(정시·지각 모두) 마감 리마인드를 건너뛴다(P9)
      AND NOT EXISTS (SELECT 1 FROM task_submissions s WHERE s.task_id = t.id)
      AND (${opts.teamIds ?? null}::uuid[] IS NULL OR t.team_id = ANY(${opts.teamIds ?? null}::uuid[]))`;
  r.teams = new Set(tasks.map((t) => t.team_id)).size;

  for (const t of tasks) {
    if (over()) {
      r.stoppedEarly = true;
      break;
    }
    const label = t.due === today ? "D-day" : "D-1";
    const key = `deadline:${label}:${t.id}:${t.due}`;
    const n = await sql`
      INSERT INTO notices (team_id, kind, title, body, related_task_id, notice_key)
      VALUES (${t.team_id}, 'deadline', ${`마감 ${label}: ${t.title}`}, ${`${t.due} 마감, 담당 ${t.nickname ?? "확인 필요"}`}, ${t.id}, ${key})
      ON CONFLICT DO NOTHING RETURNING id`;
    r.notices += n.length;
    if (!t.assignee_user_id) continue;
    const g = await sql`
      INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, related_task_id, nudge_key)
      VALUES (${t.team_id}, ${t.assignee_user_id}, 'deadline_reminder', ${t.title}, ${label === "D-day" ? "오늘 마감인 내 업무예요." : "내일 마감인 내 업무예요."}, '/letters', ${t.id}, ${key})
      ON CONFLICT DO NOTHING RETURNING id`;
    if (!g.length) continue;
    r.deadlineNudges++;
    count(await trySend(t.assignee_user_id as string, { title: `내 업무 마감 ${label}`, body: t.title as string, linkPath: "/letters", kind: "nudge", targetId: g[0].id as string }));
  }

  // 지난 하루 안에 만들어졌지만 카톡이 아직 'sent'가 아닌 참여 요청(알림 금지 시간 등)과, 때가 된 나에게 리마인드
  const pending = await sql`
    SELECT n.id, n.recipient_user_id, n.kind, n.topic FROM nudges n
    WHERE ((n.kind = 'opinion_request' AND n.created_at > now() - interval '1 day')
        OR (n.kind = 'self_reminder' AND n.scheduled_for <= now() AND n.scheduled_for > now() - interval '2 days'))
      AND (${opts.teamIds ?? null}::uuid[] IS NULL OR n.team_id = ANY(${opts.teamIds ?? null}::uuid[]))
      AND NOT EXISTS (SELECT 1 FROM notification_log l WHERE l.user_id = n.recipient_user_id AND l.channel = 'kakao_memo' AND l.kind = 'nudge' AND l.target_id = n.id AND l.result = 'sent')
    LIMIT ${MAX_NOTIFICATIONS_PER_RUN}`;
  for (const p of pending) {
    if (over()) {
      r.stoppedEarly = true;
      break;
    }
    count(await trySend(p.recipient_user_id as string, {
      title: p.kind === "self_reminder" ? "나에게 리마인드" : "(논의 후) 의견을 주세요!",
      body: p.topic as string,
      linkPath: "/letters",
      kind: "nudge",
      targetId: p.id as string,
    }));
  }
  return r;
}

import "server-only";
import { db } from "@/lib/db";

// 들어올 때 브리핑(설계 §4.2). 마지막 방문 시각은 본인 것만 읽고 쓰며, 다른 사람에게 보여 주지 않는다.
export type Brief = { firstVisit: boolean; lastSeenAt: string | null; changed: number; myDueToday: number };

export async function loadBrief(teamId: string, userId: string): Promise<Brief> {
  const sql = db();
  const [me] = await sql`SELECT last_seen_at FROM team_members WHERE team_id = ${teamId} AND user_id = ${userId}`;
  const lastSeen = (me?.last_seen_at as string | null) ?? null;
  const [due] = await sql`
    SELECT count(*)::int AS n FROM tasks
    WHERE team_id = ${teamId} AND assignee_user_id = ${userId} AND status <> 'done'
      AND due = (now() AT TIME ZONE 'Asia/Seoul')::date`;
  let changed = 0;
  if (lastSeen) {
    // 지난번 이후 팀 현황에서 새로 생기거나 바뀐 것: 바뀐 기록(change_log)의 서로 다른 항목 수(내가 한 변경은 뺌) + 팀 공지.
    // 바뀐 기록이 생기기 전(예전 승인 흐름)의 업무·결정도 센다.
    const [c] = await sql`
      SELECT (SELECT count(DISTINCT (entity, entity_id)) FROM change_log
                WHERE team_id = ${teamId} AND created_at > ${lastSeen} AND entity <> 'clarification' AND actor_user_id IS DISTINCT FROM ${userId}::uuid)
           + (SELECT count(*) FROM tasks t WHERE t.team_id = ${teamId} AND t.reverted_at IS NULL AND greatest(t.created_at, t.updated_at) > ${lastSeen}
                AND NOT EXISTS (SELECT 1 FROM change_log l WHERE l.entity = 'task' AND l.entity_id = t.id))
           + (SELECT count(*) FROM notices WHERE team_id = ${teamId} AND created_at > ${lastSeen}) AS n`;
    changed = Number(c.n);
  }
  return { firstVisit: !lastSeen, lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null, changed, myDueToday: Number(due.n) };
}

export async function markSeen(teamId: string, userId: string) {
  await db()`UPDATE team_members SET last_seen_at = now() WHERE team_id = ${teamId} AND user_id = ${userId}`;
}

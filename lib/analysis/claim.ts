// 분석할 메시지 "가져가기": 같은 팀 분석이 동시에 두 번 돌아도 한 메시지는 한 번만 분석되게 한다(13단계에서 고침).
// FOR UPDATE SKIP LOCKED로 다른 실행이 잡은 행은 건너뛰고, 잡은 행은 analyzed_at을 바로 찍는다.
// 분석하지 못한 행은 releaseMessages로 되돌려 다음 실행에서 다시 분석한다. (외부 패키지·server-only 없음 — 테스트에서 직접 씀)

type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, unknown>[]>;

export async function claimMessages(sql: Sql, teamId: string, limit: number) {
  return sql`
    UPDATE chat_messages SET analyzed_at = now()
    WHERE id IN (
      SELECT id FROM chat_messages WHERE team_id = ${teamId} AND analyzed_at IS NULL
      ORDER BY sent_at LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    RETURNING id, sent_at, sender_name, content, is_system`;
}

export async function releaseMessages(sql: Sql, teamId: string, ids: string[]) {
  if (!ids.length) return;
  await sql`UPDATE chat_messages SET analyzed_at = NULL WHERE team_id = ${teamId} AND id = ANY(${ids})`;
}

// 13단계: 분석 메시지 가져가기 동시 실행 점검(AI 없음). 사용법: npm run check:claim
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { claimMessages, releaseMessages } from "../lib/analysis/claim.ts";

const env = parseEnv(readFileSync(".env.local", "utf8"));
const s1 = neon(env.DATABASE_URL!);
const s2 = neon(env.DATABASE_URL!);
const [u] = await s1`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, '가져가기테스트') RETURNING id`;
const [t] = await s1`INSERT INTO teams (name, created_by) VALUES ('가져가기 테스트', ${u.id}) RETURNING id`;
let ok = 0;
const total = 4;
try {
  for (let i = 0; i < 60; i++) await s1`INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES (${t.id}, now() + ${`${i} minutes`}::interval, '가', ${`m${i}`}, ${`cl-${i}`})`;
  // 두 실행이 동시에 40개씩 가져가려 함 → 겹치지 않고 합계 60
  const [a, b] = await Promise.all([claimMessages(s1 as never, t.id as string, 40), claimMessages(s2 as never, t.id as string, 40)]);
  const ids = [...a, ...b].map((r) => r.id as string);
  const overlap = ids.length - new Set(ids).size;
  console.log(`동시 가져가기: ${a.length} + ${b.length} = ${ids.length}개, 겹침 ${overlap}개`);
  if (ids.length === 60 && overlap === 0) ok++;
  const again = await claimMessages(s1 as never, t.id as string, 40);
  console.log(`다시 가져가기: ${again.length}개(0이어야 함)`);
  if (again.length === 0) ok++;
  await releaseMessages(s1 as never, t.id as string, a.slice(0, 10).map((r) => r.id as string));
  const back = await claimMessages(s2 as never, t.id as string, 40);
  console.log(`10개 되돌린 뒤 다시: ${back.length}개(10이어야 함)`);
  if (back.length === 10) ok++;
  const other = await claimMessages(s1 as never, "00000000-0000-4000-8000-000000000000", 40);
  console.log(`다른 팀으로 가져가기: ${other.length}개(0이어야 함)`);
  if (other.length === 0) ok++;
} finally {
  await s1`DELETE FROM teams WHERE id = ${t.id}`;
  await s1`DELETE FROM users WHERE id = ${u.id} AND kakao_id < 0`;
}
console.log(`\n${ok}/${total} 통과`);
process.exit(ok === total ? 0 : 1);

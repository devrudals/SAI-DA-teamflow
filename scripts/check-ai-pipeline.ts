// 실제 AI로 파일 정리 1회 시험(사용자 허락 1회, 무료 모델). 가상 대화 tests/fixtures/kakao-mac-a.csv만 쓴다.
// AI 요청은 묶음 하나(형식이 틀리면 서버가 1번만 다시 시도 → 최대 2요청). 부가 작업(임베딩 등)은 하지 않는다. 테스트 데이터는 끝나면 지운다.
// 사용법: npm run dev 를 켠 뒤 node scripts/check-ai-pipeline.ts. 결과 개수만 출력(내용 없음).
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const L = await mk("실AI-하늘"), M = await mk("실AI-유나");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('실제 AI 시험팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES (${T}, ${L}, 'leader', now(), '{김하늘}'), (${T}, ${M}, 'member', now(), '{최유나}')`;
try {
  const f = new FormData();
  f.append("file", new Blob([new Uint8Array(readFileSync("tests/fixtures/kakao-mac-a.csv"))]), "kakao-mac-a.csv");
  const up = await (await fetch(`${BASE}/api/teams/${T}/uploads`, { method: "POST", headers: { cookie: cookie(L) }, body: f })).json();
  const id = up.data.uploadId as string;
  const plan = await (await fetch(`${BASE}/api/uploads/${id}/plan`, { method: "POST", headers: { cookie: cookie(L) } })).json();
  console.log(JSON.stringify({ batches: plan.data.total }));
  const started = Date.now();
  const r = await (await fetch(`${BASE}/api/dev/batch`, { method: "POST", headers: { cookie: cookie(L), "content-type": "application/json" }, body: JSON.stringify({ uploadId: id, response: "real" }) })).json();
  const p = r.data;
  const [c] = await sql`SELECT (SELECT count(*)::int FROM topics WHERE team_id = ${T}) AS topics, (SELECT count(*)::int FROM tasks WHERE team_id = ${T}) AS tasks,
    (SELECT count(*)::int FROM tasks WHERE team_id = ${T} AND status = 'done') AS done, (SELECT count(*)::int FROM decisions WHERE team_id = ${T}) AS decisions,
    (SELECT count(*)::int FROM clarifications WHERE team_id = ${T}) AS checks, (SELECT count(*)::int FROM clarifications WHERE team_id = ${T} AND ask_in_chat) AS asked,
    (SELECT count(*)::int FROM tasks WHERE team_id = ${T} AND topic_id IS NOT NULL) AS tasks_with_topic`;
  console.log(JSON.stringify({ ms: Date.now() - started, stage: p?.stage, ok: p?.ok, failed: p?.failed, failure: p?.failures?.[0]?.reason ?? null, summary: p?.summary, db: c }));
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, M]}::uuid[]) AND kakao_id < 0`;
  console.log("시험 데이터 지움");
}

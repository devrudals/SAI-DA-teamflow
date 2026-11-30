// 화면 점검용 가상 팀 만들기/지우기(AI·카카오 호출 없음). 이름은 모두 가상이고 kakao_id는 음수(실제 계정과 겹치지 않음).
// 사용법: node scripts/seed-screens.ts <출력 JSON 경로>   → 데이터 있는 팀(A·B), 빈 팀(C)을 만들고 세션 값을 그 파일에 쓴다(화면에 출력하지 않음)
//         node scripts/seed-screens.ts --clean <같은 JSON 경로> → 만든 사용자·팀을 ID로 지운다
import { readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const [a1, a2] = process.argv.slice(2);

if (a1 === "--clean") {
  const s = JSON.parse(readFileSync(a2, "utf8")) as { users: string[]; teams: string[] };
  await sql`DELETE FROM teams WHERE id = ANY(${s.teams}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${s.users}::uuid[]) AND kakao_id < 0`;
  const [left] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${s.users}::uuid[])`;
  console.log(`지움: 남은 점검 사용자 ${left.n}명`);
  process.exit(0);
}

const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const A = await mk("테스트하늘");
const B = await mk("테스트서준");
const C = await mk("테스트빈팀");
const [t1] = await sql`INSERT INTO teams (name, created_by) VALUES ('화면 점검팀', ${A}) RETURNING id`;
const [t2] = await sql`INSERT INTO teams (name, created_by) VALUES ('빈 점검팀', ${C}) RETURNING id`;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at) VALUES (${t1.id}, ${A}, 'leader', now()), (${t1.id}, ${B}, 'member', now()), (${t2.id}, ${C}, 'leader', NULL)`;
const d = (n: number) => sql`SELECT ((now() AT TIME ZONE 'Asia/Seoul')::date + ${n}::int)::text AS d`.then((r) => r[0].d as string);
const tasks: [string, string | null, number | null, string][] = [
  ["설문 문항 초안 작성", A, 0, "in_progress"],
  ["발표 자료 흐름 파트", A, 3, "planned"],
  ["경쟁 서비스 조사", B, 2, "in_progress"],
  ["참고문헌 정리", null, 5, "needs_check"],
  ["주제 회의록 공유", B, -3, "done"],
];
for (const [title, who, n, status] of tasks) {
  await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status) VALUES (${t1.id}, ${title}, ${who}, ${n === null ? null : await d(n)}::date, ${status})`;
}
await sql`INSERT INTO decisions (team_id, content, kind) VALUES (${t1.id}, '정기 회의는 화요일 저녁 8시', 'decided'), (${t1.id}, '설문 배포 채널', 'undecided')`;
await sql`INSERT INTO notices (team_id, kind, title, body, created_by) VALUES (${t1.id}, 'notice', '화요일 회의 안건', '설문 문항 검토', ${A})`;
await sql`INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body) VALUES (${t1.id}, ${A}, 'opinion_request', '발표자 정하기', '(논의 후) 의견을 주세요!')`;

const token = (uid: string) => createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3 * 3600 }, env.SESSION_SECRET!);
writeFileSync(a1, JSON.stringify({ users: [A, B, C], teams: [t1.id, t2.id], tokens: { data: token(A), empty: token(C) } }));
console.log("만듦: 사용자 3명, 팀 2개 (세션 값은 파일에만 저장)");

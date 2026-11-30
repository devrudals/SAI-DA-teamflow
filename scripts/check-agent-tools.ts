// 11단계 도구 데이터 범위 점검(AI 호출 없음 — 개발용 엔드포인트로 도구를 직접 실행). 사용법: npm run dev 를 켠 뒤 `npm run check:agent-tools`
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const tool = async (u: string, teamId: string, name: string, args: Record<string, unknown> = {}) => {
  const r = await fetch(`${BASE}/api/dev/agent-tool`, { method: "POST", headers: { cookie: cookie(u), "content-type": "application/json" }, body: JSON.stringify({ teamId, name, args }) });
  const text = await r.text();
  return { http: r.status, text, data: (JSON.parse(text) as { data: Record<string, unknown> }).data, message: (JSON.parse(text) as { message: string }).message };
};
const kst = (add = 0) => new Date(Date.now() + 9 * 3600_000 + add * 86_400_000).toISOString().slice(0, 10);

const A = await mk("에이전트테스트-나"); const B = await mk("에이전트테스트-팀원"); const X = await mk("에이전트테스트-다른팀");
const [t1] = await sql`INSERT INTO teams (name, created_by) VALUES ('에이전트 팀', ${A}) RETURNING id`;
const [t2] = await sql`INSERT INTO teams (name, created_by) VALUES ('다른 팀', ${X}) RETURNING id`;
const T = t1.id as string; const T2 = t2.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, aliases) VALUES (${T}, ${A}, 'leader', '{나}'), (${T}, ${B}, 'member', '{팀원}'), (${T2}, ${X}, 'leader', '{}')`;
const [m1] = await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES (${T}, now() - interval '2 days', '팀원', '설문조사 문항은 목요일까지 100% 끝낼게요', 'ag-1') RETURNING id`;
await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES (${T2}, now(), '남', '다른 팀의 설문조사 비밀 이야기', 'ag-2')`;
const [mine] = await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status, evidence_message_ids) VALUES (${T}, '설문 문항 작성', ${A}, ${kst(3)}, 'planned', ${[m1.id]}) RETURNING id`;
await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status) VALUES (${T}, '담당 없는 업무', NULL, NULL, 'needs_check'), (${T}, '팀원 업무', ${B}, ${kst(10)}, 'in_progress')`;
const [other] = await sql`INSERT INTO tasks (team_id, title, status) VALUES (${T2}, '다른 팀 업무', 'planned') RETURNING id`;
await sql`INSERT INTO decisions (team_id, content, kind) VALUES (${T}, '설문은 에타로', 'decided'), (${T2}, '다른 팀 결정', 'decided')`;
await sql`INSERT INTO nudges (team_id, recipient_user_id, kind, topic) VALUES (${T}, ${A}, 'opinion_request', '내 요청'), (${T}, ${B}, 'opinion_request', '팀원이 받은 요청')`;

try {
  const ov = await tool(A, T, "getMyOverview");
  check("getMyOverview: 내 업무만, 내 요청만", (ov.data.myTasks as unknown[]).length === 1 && ov.text.includes("내 요청") && !ov.text.includes("팀원이 받은 요청"));
  const lt = await tool(A, T, "listTasks", { assignee: "unassigned" });
  check("listTasks(담당 없음): 1개, '확인 필요' 표시", (lt.data.tasks as { assignee: string }[]).length === 1 && (lt.data.tasks as { assignee: string; due: string }[])[0].assignee === "확인 필요");
  const all = await tool(A, T, "listTasks", {});
  check("listTasks: 이 팀 업무 3개만(다른 팀 없음)", (all.data.tasks as unknown[]).length === 3 && !all.text.includes("다른 팀 업무"));
  const due = await tool(A, T, "listTasks", { assignee: "me", dueBefore: kst(7) });
  check("listTasks(나, 7일 안 마감): 1개 + 근거 메시지 ID", (due.data.tasks as { evidenceMessageIds: string[] }[])[0]?.evidenceMessageIds[0] === m1.id);
  const sr = await tool(A, T, "searchRecords", { query: "설문조사" });
  check("searchRecords: 이 팀 메시지만(다른 팀 메시지 없음)", (sr.data.messages as unknown[]).length === 1 && !sr.text.includes("비밀"));
  const pct = await tool(A, T, "searchRecords", { query: "%" });
  check("searchRecords: '%'는 글자 그대로 찾음(모든 메시지 아님)", (pct.data.messages as unknown[]).length === 1);
  const dec = await tool(A, T, "listDecisions", {});
  check("listDecisions: 이 팀 결정만", (dec.data.decisions as unknown[]).length === 1 && !dec.text.includes("다른 팀 결정"));
  const cs = await tool(A, T, "compareSince", { date: kst(-1) });
  check("compareSince: 기준 날짜 이후 새 업무·결정", (cs.data.tasks as unknown[]).length === 3 && (cs.data.decisions as unknown[]).length === 1);
  check("compareSince: 다른 팀 업로드 ID로는 불가", (await tool(A, T, "compareSince", { uploadId: "00000000-0000-4000-8000-000000000000" })).http === 400);
  const pr = await tool(A, T, "proposeTaskChange", { taskId: mine.id, field: "due", value: kst(5), reason: "연기 요청" });
  const [p] = await sql`SELECT status FROM proposals WHERE id = ${pr.data.proposalId}`;
  const [still] = await sql`SELECT to_char(due, 'YYYY-MM-DD') AS d FROM tasks WHERE id = ${mine.id}`;
  check("proposeTaskChange: 제안만(대기), 업무는 그대로", p?.status === "pending" && still.d === kst(3));
  check("proposeTaskChange: 다른 팀 업무는 거부", (await tool(A, T, "proposeTaskChange", { taskId: other.id, field: "due", value: kst(5), reason: "x" })).http === 400);
  check("proposeTaskChange: 담당자 변경은 지원 안 함(사람이 결정)", (await tool(A, T, "proposeTaskChange", { taskId: mine.id, field: "assignee", value: "x", reason: "x" })).http === 400);
  // 리디자인 v2 §4.6: 말로 내 업무 상태 바꾸기
  const [teamTask] = await sql`SELECT id FROM tasks WHERE team_id = ${T} AND title = '팀원 업무'`;
  const st = await tool(A, T, "setMyTaskStatus", { taskId: mine.id, status: "in_progress" });
  const [after] = await sql`SELECT status, edited_by FROM tasks WHERE id = ${mine.id}`;
  check("setMyTaskStatus: 내 업무는 바로 반영(고친 사람 = 나)", st.http === 200 && after.status === "in_progress" && after.edited_by === A, st.text.slice(0, 120));
  const [lg] = await sql`SELECT before, after, actor_user_id FROM change_log WHERE entity = 'task' AND entity_id = ${mine.id} ORDER BY id DESC LIMIT 1`;
  check("setMyTaskStatus: change_log에 바꾸기 전·후·한 사람", lg?.before?.status === "planned" && lg?.after?.status === "in_progress" && lg.actor_user_id === A);
  const undo = await fetch(`${BASE}/api/teams/${T}/revert`, { method: "POST", headers: { cookie: cookie(A), "content-type": "application/json" }, body: JSON.stringify({ entity: "task", id: mine.id }) });
  const [back] = await sql`SELECT status FROM tasks WHERE id = ${mine.id}`;
  check("되돌리기 → 원래 상태(planned)", undo.status === 200 && back.status === "planned");
  check("setMyTaskStatus: 다른 사람 업무는 거부", (await tool(A, T, "setMyTaskStatus", { taskId: teamTask.id, status: "done" })).http === 400);
  const [still2] = await sql`SELECT status FROM tasks WHERE id = ${teamTask.id}`;
  check("다른 사람 업무 상태는 그대로", still2.status === "in_progress");
  const rq = await tool(A, T, "requestStatusCheck", { taskId: teamTask.id, note: "끝났는지 궁금해요" });
  const [nq] = await sql`SELECT count(*)::int AS n FROM nudges WHERE recipient_user_id = ${B} AND kind = 'status_check'`;
  check("requestStatusCheck: 담당자에게 확인 요청만(status_check 1개)", rq.http === 200 && nq.n === 1);
  await tool(A, T, "requestStatusCheck", { taskId: teamTask.id });
  const [nq2] = await sql`SELECT count(*)::int AS n FROM nudges WHERE recipient_user_id = ${B} AND kind = 'status_check'`;
  check("같은 날 같은 업무 확인 요청은 한 번만", nq2.n === 1);
  check("requestStatusCheck: 내 업무면 거부(바로 바꾸면 됨)", (await tool(A, T, "requestStatusCheck", { taskId: mine.id })).http === 400);
  const rm = await tool(A, T, "createMyReminder", { taskId: mine.id, when: kst(1) });
  const [n] = await sql`SELECT recipient_user_id, kind FROM nudges WHERE id = ${rm.data.reminderId}`;
  check("createMyReminder: 나에게만(self_reminder)", n?.recipient_user_id === A && n.kind === "self_reminder");
  check("createMyReminder: 같은 날 다시 → 이미 있다고 안내(중복 없음)", String((await tool(A, T, "createMyReminder", { taskId: mine.id, when: kst(1) })).data.note).includes("이미"));
  check("createMyReminder: 지난 날짜 거부", (await tool(A, T, "createMyReminder", { taskId: mine.id, when: kst(-1) })).http === 400);
  const bNudges = await fetch(`${BASE}/api/nudges`, { headers: { cookie: cookie(B) } }).then((r) => r.text());
  check("내가 만든 리마인드는 팀원에게 안 보임", !bNudges.includes("설문 문항 작성"));
  const dl = await tool(A, T, "draftLetter", { text: "마감 지켜 주세요", recipient: "없는사람" });
  check("draftLetter: 없는 이름은 추측하지 않고 팀원 목록만 돌려줌(AI 호출 없음)", !!dl.data.error && (dl.data.teammates as string[]).includes("에이전트테스트-팀원"));
  check("다른 팀 데이터로 도구 실행 → 403", (await tool(A, T2, "listTasks", {})).http === 403);
  check("없는 도구 → 400", (await tool(A, T, "sendMessageToTeammate", {})).http === 400);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ANY(${[T, T2]})`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B, X]}) AND kakao_id < 0`;
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM users WHERE id = ANY(${[A, B, X]})`;
  check("테스트 데이터 정리", c === 0);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

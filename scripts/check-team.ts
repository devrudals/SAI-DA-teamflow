// P4 팀 현황 통합 점검(AI 호출 없음): 바뀐 결정 확인(N명 중 M명·본인 것만·탈퇴 시 삭제), 고치기 권한·개인 요청, 되돌리기(날짜 그대로),
// 주제 합치기·되돌리기, 결정 바꾸기 → decision_changed 개인 요청, 바뀐 곳 강조(since), 대화 속 자료, 기간, 접속 정보 비노출.
// 사용법: npm run dev 를 켠 뒤 `npm run check:team`. 테스트 사용자 4명·팀 1개를 만들고 끝나면 ID로 지운다.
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
type Body = { status: string; data: Record<string, unknown> | null; message: string };
async function api(method: string, path: string, uid: string, body?: unknown) {
  const res = await fetch(BASE + path, { method, headers: { cookie: cookie(uid), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { http: res.status, text, body: JSON.parse(text) as Body };
}
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const A = await newUser("팀장테스트");
const B = await newUser("팀원비테스트");
const C = await newUser("팀원씨테스트");
const O = await newUser("외부인테스트");
const [team] = await sql`INSERT INTO teams (name, created_by, start_date, end_date) VALUES ('현황 테스트 팀', ${A}, '2026-11-02', '2026-12-12') RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, last_seen_at) VALUES (${T}, ${A}, 'leader', now() - interval '1 day'), (${T}, ${B}, 'member', now() - interval '1 day'), (${T}, ${C}, 'member', now() - interval '1 day')`;
type Board = { tasks: { id: string; title: string; due: string | null; topicId: string | null; assignee: { userId: string } | null }[]; decisions: { id: string; supersedesId: string | null }[]; topics: { id: string; title: string }[];
  acks: Record<string, Record<string, unknown>>; changed: string[]; since: string | null; resources: { kind: string; label: string }[]; period: { start: string; end: string } };
const board = async (uid: string, since?: string) => (await api("GET", `/api/teams/${T}/board${since ? `?since=${encodeURIComponent(since)}` : ""}`, uid)).body.data as unknown as Board;

try {
  const [p1] = await sql`INSERT INTO topics (team_id, title, origin) VALUES (${T}, '설문', 'ai') RETURNING id`;
  const [p2] = await sql`INSERT INTO topics (team_id, title, origin) VALUES (${T}, '설문 배포', 'ai') RETURNING id`;
  const [msg] = await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES (${T}, now() - interval '2 hour', '비', '초안 여기요 https://docs.example.com/draft 그리고 파일: 1MB 설문 초안.docx', 'k-team-1') RETURNING id`;
  const [tB] = await sql`INSERT INTO tasks (team_id, topic_id, title, assignee_user_id, due, status, origin, evidence_message_ids) VALUES (${T}, ${p1.id}, '설문 문항 초안', ${B}, '2026-12-03', 'planned', 'ai', ${[msg.id]}) RETURNING id`;
  const [tN] = await sql`INSERT INTO tasks (team_id, topic_id, title, status, origin) VALUES (${T}, ${p2.id}, '배포 채널 조사', 'needs_check', 'ai') RETURNING id`;
  const [d0] = await sql`INSERT INTO decisions (team_id, topic_id, content, kind, origin) VALUES (${T}, ${p1.id}, '회의는 화요일 8시', 'decided', 'ai') RETURNING id`;
  const [d1] = await sql`INSERT INTO decisions (team_id, topic_id, content, kind, origin, supersedes_id) VALUES (${T}, ${p1.id}, '회의는 수요일 9시', 'decided', 'ai', ${d0.id}) RETURNING id`;
  const t0 = new Date(Date.now() - 60_000).toISOString();

  // 로그인 없이: 모두 401
  const anon = async (method: string, path: string, body?: unknown) => (await fetch(BASE + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).status;
  check("로그인 없이 팀 현황·고치기·결정 바꾸기·확인 → 401", (await anon("GET", `/api/teams/${T}/board`)) === 401 && (await anon("PATCH", `/api/teams/${T}/items`, { entity: "task", id: tB.id, set: { title: "x" } })) === 401
    && (await anon("POST", `/api/teams/${T}/items`, { decisionId: d1.id, content: "x" })) === 401 && (await anon("POST", `/api/decisions/${d1.id}/ack`)) === 401);
  check("없는 결정 확인 → 404", (await api("POST", `/api/decisions/00000000-0000-4000-8000-000000000000/ack`, B)).http === 404);
  // 기본: 구성원만, 기간·자료·확인 수
  check("외부인 팀 현황 → 403", (await api("GET", `/api/teams/${T}/board`, O)).http === 403);
  const b0 = await board(C);
  check("기간(시작·종료일) 포함", b0.period.start === "2026-11-02" && b0.period.end === "2026-12-12");
  check("대화 속 자료: 링크·파일 이름", b0.resources.some((r) => r.kind === "link" && r.label === "docs.example.com/draft") && b0.resources.some((r) => r.kind === "file" && r.label.endsWith("초안.docx")), JSON.stringify(b0.resources.map((r) => r.label)));
  check("바뀐 결정만 확인 수가 있음(0/3)", Object.keys(b0.acks).length === 1 && b0.acks[d1.id].total === 3 && b0.acks[d1.id].acked === 0);
  check("팀 현황에 마지막 방문 시각·접속 정보 없음", !/last_seen|lastSeen/i.test(JSON.stringify(b0)));

  // [확인했어요]: 본인 것만 저장, 팀에는 개수만
  const ack = await api("POST", `/api/decisions/${d1.id}/ack`, B);
  check("B가 확인 → 3명 중 1명, 본인 표시", ack.http === 200 && ack.body.data?.acked === 1 && ack.body.data?.mine === true && ack.body.data?.total === 3);
  check("확인 응답은 개수·본인 여부만", JSON.stringify(Object.keys(ack.body.data ?? {}).sort()) === JSON.stringify(["acked", "mine", "total"]));
  const bc = await board(C);
  check("C가 보면 1명, 본인 아님(누가 눌렀는지 없음)", bc.acks[d1.id].acked === 1 && bc.acks[d1.id].mine === false && JSON.stringify(Object.keys(bc.acks[d1.id]).sort()) === JSON.stringify(["acked", "mine", "total"]));
  check("두 번 눌러도 1명", (await api("POST", `/api/decisions/${d1.id}/ack`, B)).body.data?.acked === 1);
  check("외부인 확인 → 403", (await api("POST", `/api/decisions/${d1.id}/ack`, O)).http === 403);
  check("바뀌지 않은 결정 확인 → 404", (await api("POST", `/api/decisions/${d0.id}/ack`, B)).http === 404);
  check("확인 취소 → 0명", (await api("DELETE", `/api/decisions/${d1.id}/ack`, B)).body.data?.acked === 0);
  await api("POST", `/api/decisions/${d1.id}/ack`, C);

  // 고치기 권한
  check("다른 사람 업무 제목 고치기는 누구나(200)", (await api("PATCH", `/api/teams/${T}/items`, C, { entity: "task", id: tB.id, set: { title: "설문 문항 초안 작성" } })).http === 200);
  const dueC = await api("PATCH", `/api/teams/${T}/items`, C, { entity: "task", id: tB.id, set: { due: "2026-12-05" } });
  check("다른 사람이 맡은 일의 마감을 바꾸기 → 403", dueC.http === 403, dueC.body.message);
  check("담당자 본인은 마감을 바꿈", (await api("PATCH", `/api/teams/${T}/items`, B, { entity: "task", id: tB.id, set: { due: "2026-12-05" } })).http === 200);
  check("팀장은 상태를 바꿈", (await api("PATCH", `/api/teams/${T}/items`, A, { entity: "task", id: tB.id, set: { status: "in_progress" } })).http === 200);
  check("외부인 고치기 → 403", (await api("PATCH", `/api/teams/${T}/items`, O, { entity: "task", id: tB.id, set: { title: "x" } })).http === 403);
  check("팀원이 아닌 사람을 담당으로 → 400", (await api("PATCH", `/api/teams/${T}/items`, C, { entity: "task", id: tN.id, set: { assigneeUserId: O } })).http === 400);
  const asg = await api("PATCH", `/api/teams/${T}/items`, C, { entity: "task", id: tN.id, set: { assigneeUserId: B } });
  check("담당 없는 일은 누구나 담당을 정함", asg.http === 200);
  const [row] = await sql`SELECT assignee_user_id, assigned_by, status, edited_by FROM tasks WHERE id = ${tN.id}`;
  check("정한 사람·고친 사람이 남고 '확인 필요'가 풀림", row.assignee_user_id === B && row.assigned_by === C && row.edited_by === C && row.status === "planned");
  const nB = (await api("GET", "/api/nudges", B)).body.data?.items as { kind: string; topic: string }[];
  const nC = (await api("GET", "/api/nudges", C)).body.data?.items as { kind: string }[];
  check("정해진 사람(B)만 'assignment' 개인 요청을 받음", nB.some((n) => n.kind === "assignment" && n.topic === "배포 채널 조사") && !nC.some((n) => n.kind === "assignment"));

  // 되돌리기: 마감이 하루 밀리지 않고 그대로 돌아옴
  const rv = await api("POST", `/api/teams/${T}/revert`, B, { entity: "task", id: tB.id });
  const [after] = await sql`SELECT to_char(due, 'YYYY-MM-DD') AS due, status FROM tasks WHERE id = ${tB.id}`;
  check("마지막 고치기(상태) 되돌리기", rv.http === 200 && after.status === "planned");
  const rv2 = await api("POST", `/api/teams/${T}/revert`, B, { entity: "task", id: tB.id });
  const [after2] = await sql`SELECT to_char(due, 'YYYY-MM-DD') AS due, status FROM tasks WHERE id = ${tB.id}`;
  check("되돌리기를 되돌리면 상태가 다시(기록이 이어짐)", rv2.http === 200 && after2.status === "in_progress");
  const [lg] = await sql`SELECT before FROM change_log WHERE entity = 'task' AND entity_id = ${tB.id} AND action = 'update' AND after ? 'due'`;
  check("고치기 전 마감이 정확히 기록됨(시간대 때문에 하루 앞당겨지지 않음)", (lg.before as Record<string, string>).due === "2026-12-03", JSON.stringify(lg.before));

  // 주제 합치기 → 되돌리기
  const mg = await api("PATCH", `/api/teams/${T}/items`, C, { entity: "topic", id: p2.id, set: { mergeInto: p1.id } });
  const bm = await board(C);
  check("주제 합치기: 합친 주제는 사라지고 항목은 합친 곳으로", mg.http === 200 && !bm.topics.some((p) => p.id === p2.id) && bm.tasks.find((t) => t.id === tN.id)?.topicId === p1.id);
  check("자기 자신과 합치기 → 400", (await api("PATCH", `/api/teams/${T}/items`, C, { entity: "topic", id: p1.id, set: { mergeInto: p1.id } })).http === 400);
  const um = await api("POST", `/api/teams/${T}/revert`, A, { entity: "topic", id: p2.id });
  const bu = await board(C);
  check("합치기 되돌리기: 주제와 항목이 그대로 돌아옴", um.http === 200 && bu.topics.some((p) => p.id === p2.id) && bu.tasks.find((t) => t.id === tN.id)?.topicId === p2.id);

  // 결정 바꾸기 → 바뀐 결정 + 다른 팀원에게 decision_changed
  const ch = await api("POST", `/api/teams/${T}/items`, A, { decisionId: d1.id, content: "회의는 목요일 8시" });
  const newId = (ch.body.data as { id: string } | null)?.id;
  const bd = await board(B);
  check("결정 바꾸기: 새 결정이 이전 결정과 이어짐", ch.http === 201 && bd.decisions.find((d) => d.id === newId)?.supersedesId === d1.id);
  const [nn] = await sql`SELECT count(*) FILTER (WHERE recipient_user_id = ${A})::int AS a, count(*) FILTER (WHERE recipient_user_id <> ${A})::int AS others, min(link_path) AS link FROM nudges WHERE team_id = ${T} AND kind = 'decision_changed'`;
  check("바꾼 사람 말고 다른 팀원 2명에게만 확인 요청", nn.a === 0 && nn.others === 2 && nn.link === `/team?station=d:${newId}`);
  check("쟁점이 아닌 결정만 바꾸기(같은 내용 → 409)", (await api("POST", `/api/teams/${T}/items`, A, { decisionId: newId, content: "회의는 목요일 8시" })).http === 409);

  // 바뀐 곳 강조: 기준 시각 이후 다른 사람이 바꾼 것(내 변경은 뺌)
  const hb = await board(B, t0);
  check("B 기준 바뀐 곳: C·A가 고친 업무·주제·새 결정", hb.changed.includes(`task:${tN.id}`) && hb.changed.includes(`topic:${p2.id}`) && hb.changed.includes(`decision:${newId}`), hb.changed.join(","));
  const ha = await board(A, t0);
  check("A 기준 바뀐 곳에는 A가 만든 결정이 없음", !ha.changed.includes(`decision:${newId}`) && ha.changed.includes(`task:${tN.id}`));
  check("since 형식이 틀리면 400", (await api("GET", `/api/teams/${T}/board?since=어제`, B)).http === 400);

  // 팀에서 나가면 확인 기록도 삭제
  const [before] = await sql`SELECT count(*)::int AS n FROM decision_acks WHERE decision_id = ${d1.id}`;
  await sql`DELETE FROM team_members WHERE team_id = ${T} AND user_id = ${C}`;
  const [left] = await sql`SELECT count(*)::int AS n FROM decision_acks WHERE decision_id = ${d1.id}`;
  check("팀에서 나간 사람의 확인 기록은 함께 삭제", before.n === 1 && left.n === 0);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B, C, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[A, B, C, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

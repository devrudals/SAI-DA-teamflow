// 8단계 승인 흐름 통합 점검(실제 AI 호출 없음, 예전 승인 대기 후보 API — 리디자인 v2 이후에도 이전 데이터용으로 남김): 동의 확인, 후보 목록·근거, 승인 전 대시보드 미반영, 권한, 수정·거절·변경 제안.
// 사용법: npm run dev 를 켠 뒤 `npm run check:analysis`. 테스트 사용자 3명·팀 1개를 만들고 끝나면 ID로 지운다.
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
async function api(method: string, path: string, c: string, body?: unknown) {
  const res = await fetch(BASE + path, { method, headers: { cookie: c, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;

const L = await newUser("테스트-팀장");
const M = await newUser("테스트-팀원");
const O = await newUser("테스트-외부인");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('분석 테스트 팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES (${T}, ${L}, 'leader', now(), '{팀장이}'), (${T}, ${M}, 'member', NULL, '{팀원이}')`;
const [up] = await sql`INSERT INTO uploads (team_id, uploaded_by, format) VALUES (${T}, ${L}, 'mac_csv') RETURNING id`;
const [msg] = await sql`
  INSERT INTO chat_messages (team_id, upload_id, sent_at, sender_name, content, dedupe_key, analyzed_at)
  VALUES (${T}, ${up.id}, '2026-11-28T13:00:00+09:00', '팀원이', '제가 발표 자료를 12월 3일까지 만들게요', 'k-analysis-1', now()) RETURNING id`;
const ev = [msg.id as string];
const [exTask] = await sql`INSERT INTO extractions (team_id, upload_id, kind, content, evidence_message_ids) VALUES (${T}, ${up.id}, 'task', ${JSON.stringify({ title: "발표 자료", assigneeName: "팀원이", assigneeUserId: M, due: "2026-12-03", dueComputed: false, dueText: "12월 3일" })}, ${ev}) RETURNING id`;
const [exTask2] = await sql`INSERT INTO extractions (team_id, upload_id, kind, content, evidence_message_ids) VALUES (${T}, ${up.id}, 'task', ${JSON.stringify({ title: "담당자 없는 업무", assigneeName: null, assigneeUserId: null, due: null, dueComputed: false })}, ${ev}) RETURNING id`;
const [exDec] = await sql`INSERT INTO extractions (team_id, upload_id, kind, content, evidence_message_ids) VALUES (${T}, ${up.id}, 'decision', ${JSON.stringify({ content: "거절할 결정" })}, ${ev}) RETURNING id`;
const [exUnd] = await sql`INSERT INTO extractions (team_id, upload_id, kind, content, evidence_message_ids) VALUES (${T}, ${up.id}, 'undecided', ${JSON.stringify({ content: "발표자 수" })}, ${ev}) RETURNING id`;

try {
  // 동의
  const a1 = await api("POST", `/api/uploads/${up.id}/analyze`, cookie(L));
  check("팀원 전원 동의 전 분석 → 409", a1.http === 409, a1.body.message);
  await sql`UPDATE team_members SET consented_at = now() WHERE team_id = ${T}`;
  const a2 = await api("POST", `/api/uploads/${up.id}/analyze`, cookie(L));
  // 리디자인 v2: 분석은 묶음별 자동 반영으로 바뀜(scripts/check-pipeline.ts). 새 메시지가 없으면 묶음 0개(AI 안 부름)
  check("동의 후 새 메시지 없음 → 200, 묶음 0개(AI 안 부름)", a2.http === 200 && (a2.body.data as { total?: number })?.total === 0, a2.body.message);
  check("외부인 분석 요청 → 403", (await api("POST", `/api/uploads/${up.id}/analyze`, cookie(O))).http === 403);

  // 목록·근거
  const list = await api("GET", `/api/teams/${T}/extractions`, cookie(M));
  const exs = (list.body.data?.extractions ?? []) as { id: string; evidence: { text: string }[]; canDecide: boolean }[];
  check("대기 후보 4개, 모두 근거 메시지 내용 포함", exs.length === 4 && exs.every((e) => e.evidence[0]?.text?.includes("발표 자료")));
  check("팀원은 자기 업무 후보만 결정 가능 표시", exs.find((e) => e.id === exTask.id)?.canDecide === true && exs.find((e) => e.id === exDec.id)?.canDecide === false);
  check("외부인 후보 목록 → 403", (await api("GET", `/api/teams/${T}/extractions`, cookie(O))).http === 403);

  // 승인 전에는 대시보드에 없음
  const t0 = await api("GET", `/api/teams/${T}/tasks`, cookie(L));
  const d0 = await api("GET", `/api/teams/${T}/decisions`, cookie(L));
  check("승인 전 업무·결정 0개", (t0.body.data?.items as unknown[]).length === 0 && (d0.body.data?.items as unknown[]).length === 0);

  // 권한
  check("팀원이 남의 결정 후보 결정 → 403", (await api("POST", `/api/extractions/${exDec.id}/decide`, cookie(M), { decision: "approve" })).http === 403);
  check("외부인 결정 → 403", (await api("POST", `/api/extractions/${exTask.id}/decide`, cookie(O), { decision: "approve" })).http === 403);
  check("고칠 수 없는 칸 수정 → 400", (await api("POST", `/api/extractions/${exTask.id}/decide`, cookie(M), { decision: "edit", edited: { evidence: "x" } })).http === 400);
  check("외부인을 담당자로 수정 → 400", (await api("POST", `/api/extractions/${exTask2.id}/decide`, cookie(L), { decision: "edit", edited: { assigneeUserId: O } })).http === 400);

  // 담당자 본인이 마감을 고쳐 승인
  const e1 = await api("POST", `/api/extractions/${exTask.id}/decide`, cookie(M), { decision: "edit", edited: { due: "2026-12-04" } });
  check("담당자 본인이 마감 수정 후 승인", e1.http === 200, e1.body.message);
  check("같은 후보 다시 결정 → 409", (await api("POST", `/api/extractions/${exTask.id}/decide`, cookie(L), { decision: "approve" })).http === 409);
  // 팀장이 담당자 없는 업무 승인 → 확인 필요 상태
  await api("POST", `/api/extractions/${exTask2.id}/decide`, cookie(L), { decision: "approve" });
  await api("POST", `/api/extractions/${exDec.id}/decide`, cookie(L), { decision: "reject" });
  await api("POST", `/api/extractions/${exUnd.id}/decide`, cookie(L), { decision: "approve" });

  const t1 = (await api("GET", `/api/teams/${T}/tasks`, cookie(L))).body.data?.items as { title: string; due: string | null; dueComputed: boolean; status: string; assigneeUserId: string | null; evidenceMessageIds: string[] }[];
  const pres = t1.find((x) => x.title === "발표 자료");
  check("승인한 업무만 대시보드에(2개)", t1.length === 2, t1.map((x) => x.title).join(","));
  check("수정한 마감 반영·계산값 아님·담당자·근거 유지", pres?.due === "2026-12-04" && pres.dueComputed === false && pres.assigneeUserId === M && pres.evidenceMessageIds[0] === msg.id && pres.status === "planned");
  check("담당자 없는 업무는 '확인 필요' 상태", t1.find((x) => x.title === "담당자 없는 업무")?.status === "needs_check");
  const d1 = (await api("GET", `/api/teams/${T}/decisions`, cookie(L))).body.data?.items as { content: string; kind: string }[];
  check("거절한 결정은 없고, 승인한 미결정만 있음", d1.length === 1 && d1[0].content === "발표자 수" && d1[0].kind === "undecided");

  // 변경 제안
  const taskId = (await sql`SELECT id FROM tasks WHERE team_id = ${T} AND title = '발표 자료'`)[0].id;
  const [p] = await sql`INSERT INTO proposals (team_id, task_id, before, after, reason, evidence_message_ids) VALUES (${T}, ${taskId}, ${JSON.stringify({ due: "2026-12-04" })}, ${JSON.stringify({ due: { from: "2026-12-04", to: "2026-12-06", computed: true } })}, '마감 연기', ${ev}) RETURNING id`;
  const tBefore = (await api("GET", `/api/teams/${T}/tasks`, cookie(L))).body.data?.items as { title: string; due: string }[];
  check("제안 승인 전에는 업무 그대로", tBefore.find((x) => x.title === "발표 자료")?.due === "2026-12-04");
  check("외부인 제안 결정 → 403", (await api("POST", `/api/proposals/${p.id}/decide`, cookie(O), { decision: "approve" })).http === 403);
  check("담당자 본인이 제안 승인", (await api("POST", `/api/proposals/${p.id}/decide`, cookie(M), { decision: "approve" })).http === 200);
  const tAfter = (await api("GET", `/api/teams/${T}/tasks`, cookie(L))).body.data?.items as { title: string; due: string; dueComputed: boolean }[];
  const pa = tAfter.find((x) => x.title === "발표 자료");
  check("승인 후 마감 변경·계산값 표시", pa?.due === "2026-12-06" && pa.dueComputed === true);
  check("이미 결정된 제안 → 409", (await api("POST", `/api/proposals/${p.id}/decide`, cookie(L), { decision: "reject" })).http === 409);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, M, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[L, M, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

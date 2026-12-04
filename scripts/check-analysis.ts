// B안 통합 P8 반영 규칙 통합 점검(실제 AI 호출 없음, 저장해 둔 예시 응답 tests/fixtures/ai/extraction-v2-mac-a.json + 이 파일 안의 두 번째 예시):
// 파일 → 정리 → 주제·논의 흐름만 바로 반영, 업무·결정·미결정·쟁점은 반영 대기(승인 전 팀 현황 업무 0개) → 권한(팀장 또는 그 업무의 담당자)
// → [반영]·[고쳐서 반영]·[무시]·[한 번에 반영] → 두 번째 파일: 같은 업무의 마감 변경은 제안(before/after), 비슷한 업무는 비교 결과와 함께 → [기존 업무에 합치기]
// → 파일 되돌리기는 남은 대기 후보를 닫고 사람이 승인한 것은 그대로.
// 사용법: npm run dev 를 켠 뒤 `npm run check:analysis`. 테스트 사용자 4명·팀 1개를 만들고 끝나면 ID로 지운다.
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
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, { method, headers: { cookie: c, ...(body && !isForm ? { "content-type": "application/json" } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const form = (name: string, data: Buffer | string) => { const f = new FormData(); f.append("file", new Blob([typeof data === "string" ? data : new Uint8Array(data)]), name); return f; };
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const fixture = JSON.parse(readFileSync("tests/fixtures/ai/extraction-v2-mac-a.json", "utf8"));
delete fixture._note;

type Ex = { id: string; kind: string; content: Record<string, unknown>; evidence: { text: string }[]; canDecide: boolean; quick: boolean };
type Pr = { id: string; taskId: string; taskTitle: string; after: Record<string, { to?: unknown }>; canDecide: boolean };
type BoardT = { id: string; title: string; status: string; due: string | null; origin: string; editedBy: unknown; approvedBy?: { userId: string } | null; requirements?: string | null; assignee: { userId: string } | null };
const board = async (c: string) => (await api("GET", `/api/teams/${T}/board`, c)).body.data as { tasks: BoardT[]; decisions: { content: string; kind: string }[]; topics: unknown[]; pending: number };
const pending = async (c: string) => (await api("GET", `/api/teams/${T}/extractions`, c)).body.data as { extractions: Ex[]; proposals: Pr[] };
const title = (e: Ex) => String(e.content.title ?? e.content.content ?? "");

const L = await newUser("테스트-하늘");   // 팀장, 대화 속 '김하늘'
const M = await newUser("테스트-유나");   // 팀원, 대화 속 '최유나'
const D = await newUser("테스트-도윤");   // 팀원, 대화 속 '이도윤'
const O = await newUser("테스트-외부인");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('반영 규칙 점검팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES
  (${T}, ${L}, 'leader', now(), '{김하늘}'), (${T}, ${M}, 'member', now(), '{최유나}'), (${T}, ${D}, 'member', now(), '{이도윤}')`;

try {
  // ── 1) 첫 파일 정리: 주제·논의 흐름만 바로 반영 ──
  const u1 = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("a.csv", readFileSync("tests/fixtures/kakao-mac-a.csv")));
  const up1 = u1.body.data?.uploadId as string;
  check("대화 파일 올리기 → 201", u1.http === 201, `${u1.http} ${u1.body.message}`);
  await api("POST", `/api/uploads/${up1}/plan`, cookie(L));
  const r1 = await api("POST", "/api/dev/batch", cookie(L), { uploadId: up1, response: fixture });
  const s1 = r1.body.data?.summary as { topics: number; pending: number; tasks: number; decisions: number; changes: number };
  check("정리 요약: 주제 2개, 반영 대기 8개(업무 5·결정/미결정/쟁점 3)", s1?.topics === 2 && s1.pending === 8 && s1.tasks === 5 && s1.decisions === 3, JSON.stringify(s1));

  const b0 = await board(cookie(L));
  check("승인 전 팀 현황 업무 0개", b0.tasks.length === 0, `${b0.tasks.length}개`);
  check("승인 전 팀 현황 결정·미결정 0개", b0.decisions.length === 0, `${b0.decisions.length}개`);
  check("주제·논의 흐름은 바로 반영(주제 2개)", b0.topics.length === 2);
  check("팀 현황에는 '반영 대기 8개'만", b0.pending === 8, `${b0.pending}`);
  const [{ n: aiLogs }] = await sql`SELECT count(*)::int AS n FROM change_log WHERE team_id = ${T} AND actor_user_id IS NULL AND entity IN ('task', 'decision')`;
  check("AI가 업무·결정을 직접 쓴 기록 0개(change_log)", aiLogs === 0, `${aiLogs}`);

  // ── 2) 대기 목록: 근거·비교·권한 ──
  const pl = await pending(cookie(M));
  check("대기 목록 8개, 모두 근거 원문 포함", pl.extractions.length === 8 && pl.extractions.every((e) => e.evidence.length > 0 && e.evidence[0].text.length > 0));
  check("새 업무 후보마다 기존 업무 비교 결과", pl.extractions.filter((e) => e.kind === "task").every((e) => !!e.content.compare));
  check("팀원(담당 아님)은 결정 권한 없음 표시", pl.extractions.every((e) => e.canDecide === false));
  const plD = await pending(cookie(D));
  const survey = plD.extractions.find((e) => title(e) === "유사 서비스 조사")!;
  check("담당자 본인은 자기 업무 후보만 결정 가능", survey.canDecide && plD.extractions.filter((e) => e.canDecide).length === 1);
  check("외부인 대기 목록 → 403", (await api("GET", `/api/teams/${T}/extractions`, cookie(O))).http === 403);
  const decision = pl.extractions.find((e) => e.kind === "decision")!;
  check("팀원이 결정 후보 반영 → 403", (await api("POST", `/api/extractions/${decision.id}/decide`, cookie(M), { decision: "approve" })).http === 403);
  check("외부인 반영 → 403", (await api("POST", `/api/extractions/${survey.id}/decide`, cookie(O), { decision: "approve" })).http === 403);
  check("담당 아닌 팀원이 업무 후보 반영 → 403", (await api("POST", `/api/extractions/${survey.id}/decide`, cookie(M), { decision: "approve" })).http === 403);

  // ── 3) [반영]: 담당자 본인 ──
  const a1 = await api("POST", `/api/extractions/${survey.id}/decide`, cookie(D), { decision: "approve" });
  check("담당자 본인 [반영] → 200", a1.http === 200, a1.body.message);
  const b1 = await board(cookie(L));
  const t1 = b1.tasks.find((t) => t.title === "유사 서비스 조사");
  check("반영한 업무만 팀 현황에(1개), 승인한 사람 표시('AI 정리' 아님)", b1.tasks.length === 1 && t1?.approvedBy?.userId === D && t1.origin === "ai" && t1.editedBy === null, JSON.stringify(t1?.approvedBy));
  check("같은 후보 다시 결정 → 409", (await api("POST", `/api/extractions/${survey.id}/decide`, cookie(L), { decision: "approve" })).http === 409);
  const [{ n: apLog }] = await sql`SELECT count(*)::int AS n FROM change_log WHERE team_id = ${T} AND entity = 'task' AND entity_id = ${t1!.id} AND action = 'create' AND actor_user_id = ${D}`;
  check("반영 기록은 승인한 사람으로 change_log에", apLog === 1);

  // ── 4) [고쳐서 반영]: 팀장이 담당자 없는 업무에 담당·수행 조건을 정함 ──
  const refs = pl.extractions.find((e) => title(e) === "참고문헌 정리")!;
  check("팀 밖 사람을 담당으로 → 400", (await api("POST", `/api/extractions/${refs.id}/decide`, cookie(L), { decision: "edit", edited: { assigneeUserId: O } })).http === 400);
  check("고칠 수 없는 칸 → 400", (await api("POST", `/api/extractions/${refs.id}/decide`, cookie(L), { decision: "edit", edited: { evidence: "x" } })).http === 400);
  const e1 = await api("POST", `/api/extractions/${refs.id}/decide`, cookie(L), { decision: "edit", edited: { assigneeUserId: M, requirements: "APA 형식, 10개 이상" } });
  check("팀장 [고쳐서 반영] → 200", e1.http === 200, e1.body.message);
  const [rt] = await sql`SELECT assignee_user_id, assigned_by, assigned_via, edited_by, requirements, status FROM tasks WHERE team_id = ${T} AND title = '참고문헌 정리'`;
  check("고친 값 반영(담당·수행 조건), 정한 사람·고친 사람 기록", rt?.assignee_user_id === M && rt.assigned_by === L && rt.assigned_via === "answer" && rt.edited_by === L && rt.requirements === "APA 형식, 10개 이상" && rt.status === "planned", JSON.stringify(rt));
  const [{ n: nn }] = await sql`SELECT count(*)::int AS n FROM nudges WHERE team_id = ${T} AND kind = 'assignment' AND recipient_user_id = ${M}`;
  check("담당으로 정해진 사람에게만 개인 요청(assignment) 1개", nn === 1, `${nn}`);

  // ── 5) [무시]: 쟁점 거절 → 현황에 없음 ──
  const issue = pl.extractions.find((e) => e.kind === "issue")!;
  check("팀장 [무시] → 200", (await api("POST", `/api/extractions/${issue.id}/decide`, cookie(L), { decision: "reject" })).http === 200);

  // ── 6) [한 번에 반영]: 겹침·빈칸 없는 것만(서버가 다시 고름) ──
  const left = (await pending(cookie(L))).extractions;
  const quick = left.filter((e) => e.quick).map((e) => title(e)).sort();
  check("한 번에 반영 대상 = 결정·미결정·빈칸 없는 업무(담당 미연결·완료 애매 제외)", JSON.stringify(quick) === JSON.stringify(["서비스 이름은 사이다", "설문 문항 초안", "설문 배포 채널"].sort()), quick.join(","));
  const bulk = await api("POST", `/api/teams/${T}/extractions/approve`, cookie(L), { extractions: left.map((e) => e.id) });
  const br = bulk.body.data as { approved: number; skipped: unknown[] };
  check("한 번에 반영 → 3개 반영, 2개는 하나씩 확인", bulk.http === 200 && br.approved === 3 && br.skipped.length === 2, bulk.body.message);
  const b2 = await board(cookie(L));
  check("반영 후 팀 현황: 업무 3·결정/미결정 2, 반영 대기 2", b2.tasks.length === 3 && b2.decisions.length === 2 && b2.pending === 2, `${b2.tasks.length}/${b2.decisions.length}/${b2.pending}`);
  check("거절한 쟁점은 팀 현황에 없음", !b2.decisions.some((d) => d.content.includes("발표")));

  // ── 7) 두 번째 파일: 같은 업무의 마감 변경 → 제안, 비슷한 새 업무 → 비교 결과 ──
  const csv2 = "﻿Date,User,Message\n2026-11-29 10:00:00,김하늘,설문 문항 초안은 12월 1일까지로 미룰게요\n2026-11-29 10:01:00,김하늘,설문 문항 초안 보완본도 제가 12월 3일까지 만들게요. 10문항 이내로요\n";
  const fixture2 = { segments: [{ segmentId: "s1", topics: [{ key: "k1", title: "설문 준비", summary: "설문 초안 일정 조정", evidence: ["m1", "m2"] }], issues: [], decisions: [], undecided: [],
    tasks: [
      { topicKey: "k1", title: "설문 문항 초안", assigneeName: "김하늘", dueText: "12월 1일", dueDate: "2026-12-01", status: "planned", evidence: ["m1"] },
      { topicKey: "k1", title: "설문 문항 보완본", assigneeName: "김하늘", dueText: "12월 3일", dueDate: "2026-12-03", status: "planned", requirements: "10문항 이내", evidence: ["m2"] },
    ], changes: [] }] };
  const u2 = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("b.csv", csv2));
  const up2 = u2.body.data?.uploadId as string;
  await api("POST", `/api/uploads/${up2}/plan`, cookie(L));
  const r2 = await api("POST", "/api/dev/batch", cookie(L), { uploadId: up2, response: fixture2 });
  const s2 = r2.body.data?.summary as { pending: number; tasks: number; changes: number };
  check("두 번째 파일: 마감 변경 제안 1 + 새 업무 후보 1", s2?.changes === 1 && s2.tasks === 1, JSON.stringify(s2));
  const p2 = await pending(cookie(L));
  const prop = p2.proposals.find((p) => p.taskTitle === "설문 문항 초안");
  check("제안은 before/after(마감 11/30 → 12/1)", (prop?.after.due as { to?: string })?.to === "2026-12-01", JSON.stringify(prop?.after));
  const surveyTask = (await board(cookie(L))).tasks.find((t) => t.title === "설문 문항 초안");
  check("제안 승인 전에는 업무 마감 그대로", surveyTask?.due === "2026-11-30", surveyTask?.due ?? "");
  check("담당 아닌 팀원이 제안 반영 → 403", (await api("POST", `/api/proposals/${prop!.id}/decide`, cookie(M), { decision: "approve" })).http === 403);
  check("담당자(팀장) 제안 [반영] → 200", (await api("POST", `/api/proposals/${prop!.id}/decide`, cookie(L), { decision: "approve" })).http === 200);
  const [st] = await sql`SELECT to_char(due, 'YYYY-MM-DD') AS due FROM tasks WHERE id = ${surveyTask!.id}`;
  const [{ n: upLog }] = await sql`SELECT count(*)::int AS n FROM change_log WHERE entity_id = ${surveyTask!.id} AND action = 'update' AND actor_user_id = ${L} AND before->>'due' = '2026-11-30'`;
  check("승인 후 마감 12/1, 바꾸기 전 값과 승인한 사람 기록(되돌리기 가능)", st.due === "2026-12-01" && upLog === 1, `${st.due} ${upLog}`);

  const sim = p2.extractions.find((e) => title(e) === "설문 문항 보완본")!;
  const cmp = sim.content.compare as { type: string; bestMatch: { taskId: string; score: number } | null; changes: Record<string, { changed: boolean }> | null };
  check("비슷한 업무: 가장 비슷한 기존 업무·유사도(0.16 이상)·바뀐 칸", cmp.type === "possible_duplicate" && cmp.bestMatch?.taskId === surveyTask!.id && cmp.bestMatch.score >= 0.16 && !!cmp.changes?.requirements.changed,
    `${cmp.type} ${cmp.bestMatch?.score} ${JSON.stringify(cmp.changes)}`);
  check("겹칠 수 있는 후보는 [한 번에 반영]에서 빠짐", sim.quick === false);
  const mg = await api("POST", `/api/extractions/${sim.id}/decide`, cookie(L), { decision: "approve", target: { mode: "merge", taskId: surveyTask!.id, fields: ["requirements"] } });
  const b3 = await board(cookie(L));
  const merged = b3.tasks.find((t) => t.id === surveyTask!.id);
  check("기존 업무에 합치기: 고른 칸(수행 조건)만 반영, 새 업무 안 생김", mg.http === 200 && merged?.requirements === "10문항 이내" && merged.due === "2026-12-01" && b3.tasks.length === 3, `${mg.body.message} ${merged?.requirements}`);

  // ── 8) 파일 되돌리기: 남은 대기 후보는 닫고, 사람이 승인한 것은 그대로 ──
  const rv = await api("POST", `/api/uploads/${up1}/revert`, cookie(L));
  const b4 = await board(cookie(L));
  check("첫 파일 되돌리기 → 남은 대기 0, 승인한 업무·결정은 그대로", rv.http === 200 && b4.pending === 0 && b4.tasks.length === 3 && b4.decisions.length === 2, `${rv.body.message} pending ${b4.pending} tasks ${b4.tasks.length}`);
  check("되돌린 파일이 만든 주제는 숨김(주제 0개)", b4.topics.length === 0, `${b4.topics.length}`);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, M, D, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[L, M, D, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

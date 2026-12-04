// B안 통합 P9 결과물 제출 통합 점검(AI 호출 없음): 정시·지각 제출(지각 분), 재제출 이력, 권한(담당자·팀장만 제출, 팀원은 조회만, 외부인 403, 다른 팀 업무 404),
// 링크 형식 400, 제출 뒤에도 진행 상태 그대로, 참여 기록(P10), "끝남으로 바꿀까요?" 한 번만, 팀 현황 제출 상태 4가지, 마감 리마인드 건너뛰기, 에이전트 getSubmissionStatus, 수행 조건 고치기.
// 사용법: npm run dev 를 켠 뒤 `npm run check:submissions`. 테스트 사용자·팀은 끝나면 ID로 지운다.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";
import { lateMinutes } from "../lib/model/submission.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });
type Body = { status: string; data: Record<string, unknown> | null; message: string };
async function api(method: string, path: string, uid: string, body?: unknown) {
  const res = await fetch(BASE + path, { method, headers: { cookie: cookie(uid), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const day = async (n: number) => (await sql`SELECT ((now() AT TIME ZONE 'Asia/Seoul')::date + ${n}::int)::text AS d`)[0].d as string;

const L = await newUser("테스트-팀장");
const A = await newUser("테스트-담당");
const M = await newUser("테스트-팀원");
const O = await newUser("테스트-외부인");
const [t1] = await sql`INSERT INTO teams (name, created_by) VALUES ('제출 점검팀', ${L}) RETURNING id`;
const [t2] = await sql`INSERT INTO teams (name, created_by) VALUES ('다른 팀', ${O}) RETURNING id`;
const T = t1.id as string, T2 = t2.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at) VALUES (${T}, ${L}, 'leader', now()), (${T}, ${A}, 'member', now()), (${T}, ${M}, 'member', now()), (${T2}, ${O}, 'leader', now())`;
const task = async (title: string, due: string | null, status = "planned", team = T, who: string | null = A) =>
  (await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status, origin) VALUES (${team}, ${title}, ${who}, ${due}, ${status}, 'human') RETURNING id`)[0].id as string;
const sub = (team: string, id: string) => `/api/teams/${team}/tasks/${id}/submissions`;

try {
  const future = await task("발표 자료", await day(3), "in_progress");
  const past = await task("조사 보고서", await day(-2));
  const overdue = await task("설문 정리", await day(-1));
  const fresh = await task("회의록", await day(5));
  const today = await task("오늘 마감 업무", await day(0));
  const todayOpen = await task("오늘 마감 안 낸 업무", await day(0));
  const other = await task("다른 팀 업무", await day(3), "planned", T2, O);

  // 1) 정시 제출: 담당자. 진행 상태는 그대로, "끝남으로 바꿀까요?" 한 번
  const s1 = await api("POST", sub(T, future), A, { url: "https://docs.example.com/slides-v1" });
  const d1 = s1.body.data as { submission: { lateMinutes: number }; askedDone: boolean; status: string } | null;
  check("담당자 정시 제출 → 201, 지각 0분", s1.http === 201 && d1?.submission.lateMinutes === 0, s1.body.message);
  const [st1] = await sql`SELECT status FROM tasks WHERE id = ${future}`;
  check("제출 뒤에도 진행 상태 그대로(진행 중)", st1.status === "in_progress", st1.status);
  check("담당자 첫 제출 → 사이다가 '끝남으로 바꿀까요?' 물음", d1?.askedDone === true && s1.body.message.includes("끝남"));

  // 2) 재제출: 이력으로 쌓이고, 다시 묻지 않음
  const s2 = await api("POST", sub(T, future), A, { url: "https://docs.example.com/slides-v2" });
  check("재제출 → 201, 다시 묻지 않음", s2.http === 201 && (s2.body.data as { askedDone: boolean }).askedDone === false);
  const h = await api("GET", sub(T, future), M);
  const hd = h.body.data as { state: string; count: number; items: { url: string; lateMinutes: number }[] };
  check("팀원도 이력 조회 → 200, 2번(최신 먼저), 지우지 않고 쌓임", h.http === 200 && hd.count === 2 && hd.items[0].url.endsWith("v2") && hd.items[1].url.endsWith("v1"), JSON.stringify(hd.items.map((x) => x.url)));
  check("제출 상태 '제출 완료'(submitted)", hd.state === "submitted");
  const [{ asks }] = await sql`SELECT count(*)::int AS asks FROM nudges WHERE recipient_user_id = ${A} AND nudge_key = ${`submitted:${future}`}`;
  check("'끝남으로 바꿀까요?' 개인 요청은 담당자에게 1개만", asks === 1, `${asks}`);
  const [st2] = await sql`SELECT status FROM tasks WHERE id = ${future}`;
  check("재제출 뒤에도 진행 상태 그대로", st2.status === "in_progress");

  // 3) 지각 제출: 서버가 지각 분 계산(마감 다음 날 00:00 서울 이후, 올림·최소 1분)
  const s3 = await api("POST", sub(T, past), A, { url: "https://docs.example.com/report" });
  const [row] = await sql`SELECT to_char(t.due, 'YYYY-MM-DD') AS due, s.submitted_at, s.late_minutes FROM task_submissions s JOIN tasks t ON t.id = s.task_id WHERE s.task_id = ${past}`;
  const expect = lateMinutes(row.due as string, new Date(row.submitted_at as string));
  check("지각 제출 → 201, 지각 분 = 서버 계산(1일 넘게)", s3.http === 201 && row.late_minutes === expect && row.late_minutes > 1440, `${row.late_minutes}분 / 계산 ${expect}분 — ${s3.body.message}`);
  check("지각 제출 상태 '지각 제출', 진행 상태 그대로(예정)", (await api("GET", sub(T, past), A)).body.data?.state === "late_submitted" && (await sql`SELECT status FROM tasks WHERE id = ${past}`)[0].status === "planned");

  // 4) 권한
  check("담당 아닌 팀원 제출 → 403", (await api("POST", sub(T, fresh), M, { url: "https://docs.example.com/x" })).http === 403);
  const ls = await api("POST", sub(T, fresh), L, { url: "https://docs.example.com/leader" });
  check("팀장 제출 → 201(담당자가 아니라 '끝남' 질문 없음)", ls.http === 201 && (ls.body.data as { askedDone: boolean }).askedDone === false);
  check("외부인 조회 → 403", (await api("GET", sub(T, future), O)).http === 403);
  check("다른 팀 업무(내 팀 주소로) 조회 → 404", (await api("GET", sub(T, other), L)).http === 404);
  check("다른 팀 업무(내 팀 주소로) 제출 → 404", (await api("POST", sub(T, other), L, { url: "https://docs.example.com/x" })).http === 404);

  // 5) 링크 형식
  const bad = await Promise.all(["http://docs.example.com/a", "javascript:alert(1)", "docs.example.com", "https://a b.com", `https://example.com/${"a".repeat(1990)}`]
    .map((url) => api("POST", sub(T, fresh), L, { url }).then((r) => r.http)));
  check("링크 형식 오류(http·javascript·주소 아님·공백·2,000자 넘음) → 모두 400", bad.every((x) => x === 400), bad.join(","));
  check("링크 없이 → 400", (await api("POST", sub(T, fresh), L, {})).http === 400);
  const [{ n: badRows }] = await sql`SELECT count(*)::int AS n FROM task_submissions WHERE task_id = ${fresh}`;
  check("거부된 링크는 저장 안 됨", badRows === 1, `${badRows}`);

  // 6) 팀 현황 제출 상태 4가지
  const b = (await api("GET", `/api/teams/${T}/board`, M)).body.data as { tasks: { id: string; status: string; submission?: { state: string; count: number } }[] };
  const st = (id: string) => b.tasks.find((x) => x.id === id)?.submission?.state;
  check("팀 현황: 제출 완료 / 지각 제출 / 마감 지남·미제출 / 미제출", st(future) === "submitted" && st(past) === "late_submitted" && st(overdue) === "overdue" && st(todayOpen) === "not_submitted",
    `${st(future)} ${st(past)} ${st(overdue)} ${st(todayOpen)}`);

  // 7) 마감 리마인드: 이미 낸 업무는 건너뜀
  await api("POST", sub(T, today), A, { url: "https://docs.example.com/today" });
  const cron = await api("POST", "/api/dev/cron", A);
  const rem = await sql`SELECT related_task_id FROM nudges WHERE team_id = ${T} AND kind = 'deadline_reminder'`;
  const remIds = rem.map((r) => r.related_task_id as string);
  check("오늘 마감 리마인드: 낸 업무는 건너뛰고, 안 낸 업무만", cron.http === 200 && !remIds.includes(today) && remIds.includes(todayOpen), `${cron.http} ${remIds.length}개`);
  const [{ nt }] = await sql`SELECT count(*)::int AS nt FROM notices WHERE team_id = ${T} AND related_task_id = ${today}`;
  check("낸 업무는 팀 마감 공지도 없음", nt === 0);

  // 8) 에이전트 도구: 내가 안 낸 결과물
  const ag = await api("POST", "/api/dev/agent-tool", A, { teamId: T, name: "getSubmissionStatus", args: { assignee: "me", only: "unsubmitted" } });
  const ids = ((ag.body.data?.tasks as { taskId: string; submission: string }[]) ?? []).map((x) => x.taskId).sort();
  check("getSubmissionStatus(me, unsubmitted) → 내가 안 낸 업무만(마감 지남 포함)", ag.http === 200 && JSON.stringify(ids) === JSON.stringify([overdue, todayOpen].sort()), JSON.stringify((ag.body.data?.tasks as { title: string; submission: string }[])?.map((x) => `${x.title}:${x.submission}`)));
  const agAll = await api("POST", "/api/dev/agent-tool", M, { teamId: T, name: "getSubmissionStatus", args: { assignee: "anyone" } });
  check("getSubmissionStatus(anyone) → 팀 업무 전체·다른 팀 업무 없음", ((agAll.body.data?.tasks as { taskId: string }[]) ?? []).length === 6 && !((agAll.body.data?.tasks as { taskId: string }[]) ?? []).some((x) => x.taskId === other));

  // 9) "끝남으로 바꾸기"는 담당자 본인 고치기(바뀐 기록·되돌리기), 수행 조건 고치기
  const nd = await api("GET", "/api/nudges", A);
  const ask = (nd.body.data?.items as { askDone?: { taskId: string; taskStatus: string } | null }[]).find((x) => x.askDone?.taskId === future);
  check("내 개인 요청에 '끝남으로 바꿀까요?'(업무·지금 상태)", ask?.askDone?.taskStatus === "in_progress");
  check("담당자가 끝남으로 바꾸기 → 200", (await api("PATCH", `/api/teams/${T}/items`, A, { entity: "task", id: future, set: { status: "done" } })).http === 200);
  const rq = await api("PATCH", `/api/teams/${T}/items`, M, { entity: "task", id: fresh, set: { requirements: "표 2개 이상, A4 2쪽" } });
  const [rr] = await sql`SELECT requirements FROM tasks WHERE id = ${fresh}`;
  const [{ lg }] = await sql`SELECT count(*)::int AS lg FROM change_log WHERE entity_id = ${fresh} AND actor_user_id = ${M} AND after ? 'requirements'`;
  check("팀원이 수행 조건 고치기 → 저장·바뀐 기록", rq.http === 200 && rr.requirements === "표 2개 이상, A4 2쪽" && lg === 1, rq.body.message);
  check("수행 조건 2,000자 넘음 → 400", (await api("PATCH", `/api/teams/${T}/items`, M, { entity: "task", id: fresh, set: { requirements: "가".repeat(2001) } })).http === 400);

  // 10) 참여 기록(P10): 행동만 — 결과물을 낸 업무(정시·지각, 다시 낸 것은 하나로), 결정 확인은 본인 것만
  const [od] = await sql`INSERT INTO decisions (team_id, content, kind, origin) VALUES (${T}, '예전 결정', 'decided', 'human') RETURNING id`;
  const [nd2] = await sql`INSERT INTO decisions (team_id, content, kind, origin, supersedes_id) VALUES (${T}, '바뀐 결정', 'decided', 'human', ${od.id}) RETURNING id`;
  await api("POST", `/api/decisions/${nd2.id}/ack`, A);
  const bA = (await api("GET", `/api/teams/${T}/board`, A)).body.data as { participation: Record<string, { onTime: number; late: number }>; myAcks: number };
  const bM = (await api("GET", `/api/teams/${T}/board`, M)).body.data as { participation: Record<string, { onTime: number; late: number }>; myAcks: number };
  check("참여 기록: 담당자 정시 2·지각 1(다시 낸 것은 하나로), 팀장 정시 1", JSON.stringify(bA.participation[A]) === JSON.stringify({ onTime: 2, late: 1 }) && JSON.stringify(bA.participation[L]) === JSON.stringify({ onTime: 1, late: 0 }), JSON.stringify(bA.participation));
  check("참여 기록은 팀원 모두가 같게 봄, 결정 확인 수는 본인 것만(A 1, M 0)", JSON.stringify(bM.participation) === JSON.stringify(bA.participation) && bA.myAcks === 1 && bM.myAcks === 0);
  const raw = JSON.stringify(bM);
  check("팀 현황 응답에 대화 수·발언량·점수·순위 칸 없음", !/"(messageCount|messages_count|chatCount|speech|score|rank)"/i.test(raw) && !JSON.stringify(bM.participation).includes("ack"));
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ANY(${[T, T2]}::uuid[])`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, A, M, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[L, A, M, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

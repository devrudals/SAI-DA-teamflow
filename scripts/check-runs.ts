// 정리 도구 통합 점검(실제 AI 호출 없음, 저장해 둔 예시 응답): [주제 다시 묶기]·되돌리기, [이 대화 다시 정리하기]·되돌리기,
// 대화 속 이름 연결 → 담당자 채우기, 권한. 사용법: npm run dev 를 켠 뒤 `npm run check:runs`. 테스트 데이터는 끝나면 ID로 지운다.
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
async function api(method: string, path: string, uid: string | null, body?: unknown) {
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, { method, headers: { ...(uid ? { cookie: cookie(uid) } : {}), ...(body && !isForm ? { "content-type": "application/json" } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const form = (name: string, data: Buffer) => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(data)]), name); return f; };
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const fixture = JSON.parse(readFileSync("tests/fixtures/ai/extraction-v2-mac-a.json", "utf8"));
delete fixture._note;
const L = await newUser("테스트-하늘");
const M = await newUser("테스트-민재");
const O = await newUser("테스트-외부인");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('정리 도구 점검팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES (${T}, ${L}, 'leader', now(), '{김하늘}'), (${T}, ${M}, 'member', now(), '{}')`;
const live = async () => (await sql`
  SELECT ((SELECT count(*) FROM tasks WHERE team_id = ${T} AND reverted_at IS NULL) + (SELECT count(*) FROM decisions WHERE team_id = ${T} AND reverted_at IS NULL)
       + (SELECT count(*) FROM topic_notes WHERE team_id = ${T} AND reverted_at IS NULL))::int AS n`)[0].n as number;
const looseN = async () => (await sql`
  SELECT ((SELECT count(*) FROM tasks WHERE team_id = ${T} AND reverted_at IS NULL AND topic_id IS NULL AND edited_by IS NULL)
       + (SELECT count(*) FROM decisions WHERE team_id = ${T} AND reverted_at IS NULL AND topic_id IS NULL AND edited_by IS NULL)
       + (SELECT count(*) FROM topic_notes WHERE team_id = ${T} AND reverted_at IS NULL AND topic_id IS NULL))::int AS n`)[0].n as number;
try {
  // 준비: 업로드 → 정리(예시 응답) → 팀장이 반영 대기 후보를 모두 반영(P8) → 예전 데이터처럼 모든 항목을 '주제 없이'로, 사람이 고친 결정 1개
  const up = await api("POST", `/api/teams/${T}/uploads`, L, form("a.csv", readFileSync("tests/fixtures/kakao-mac-a.csv")));
  const uploadId = up.body.data?.uploadId as string;
  await api("POST", `/api/uploads/${uploadId}/plan`, L);
  await api("POST", "/api/dev/batch", L, { uploadId, response: fixture });
  for (const e of await sql`SELECT id FROM extractions WHERE team_id = ${T} AND status = 'pending'`) await api("POST", `/api/extractions/${e.id}/decide`, L, { decision: "approve" });
  const notesN = async (upload: string) => (await sql`SELECT count(*)::int AS n FROM topic_notes WHERE upload_id = ${upload} AND reverted_at IS NULL`)[0].n as number;
  const notes0 = await notesN(uploadId);
  await sql`UPDATE tasks SET topic_id = NULL WHERE team_id = ${T}`;
  await sql`UPDATE decisions SET topic_id = NULL WHERE team_id = ${T}`;
  await sql`UPDATE topic_notes SET topic_id = NULL WHERE team_id = ${T}`;
  await sql`UPDATE topics SET reverted_at = now() WHERE team_id = ${T}`;
  const [human] = await sql`INSERT INTO decisions (team_id, content, kind, origin, upload_id, edited_by, edited_at) VALUES (${T}, '사람이 고친 결정', 'decided', 'ai', ${uploadId}, ${L}, now()) RETURNING id`;
  const eligible = await looseN();
  const before = await live();
  check("준비: 정리된 항목이 모두 '주제 없이'", eligible >= 4, `항목 ${eligible}`);

  // 권한
  check("로그인 없이 다시 묶기·다시 정리·되돌리기·이름 연결 → 401",
    (await api("POST", `/api/teams/${T}/regroup`, null)).http === 401 && (await api("POST", `/api/teams/${T}/reanalyze`, null, { uploadId })).http === 401
    && (await api("POST", `/api/teams/${T}/runs`, null, { runId: uploadId })).http === 401 && (await api("POST", `/api/teams/${T}/aliases`, null, { mappings: [{ chatName: "x", memberId: null }] })).http === 401);
  check("외부인 → 403", (await api("POST", `/api/teams/${T}/regroup`, O)).http === 403 && (await api("POST", `/api/teams/${T}/reanalyze`, O, { uploadId })).http === 403
    && (await api("POST", `/api/teams/${T}/aliases`, O, { mappings: [{ chatName: "정민재", memberId: M }] })).http === 403);

  // [주제 다시 묶기]: k3은 대화에 없는 이름 → 첫 항목 글로 바뀜
  const assign = Array.from({ length: eligible }, (_, i) => ({ item: `i${i + 1}`, topic: i === eligible - 1 ? "k3" : i % 2 ? "k2" : "k1" }));
  const rg = await api("POST", "/api/dev/regroup", L, { teamId: T, response: { topics: [{ key: "k1", title: "서비스 이름" }, { key: "k2", title: "설문" }, { key: "k3", title: "우주 여행 계획" }], assign } });
  const rd = rg.body.data as { runId: string; topics: number; loose: number; moved: number; renamed: number } | null;
  check("다시 묶기 → 주제 3개, 주제 없이 0, 모두 옮김", rg.http === 200 && rd?.topics === 3 && rd.loose === 0 && rd.moved === eligible, JSON.stringify(rd));
  check("대화에 없는 주제 이름은 바꿈(지어내지 않기)", rd?.renamed === 1 && !(await sql`SELECT 1 FROM topics WHERE team_id = ${T} AND title = '우주 여행 계획' AND reverted_at IS NULL`).length);
  check("다시 묶은 뒤 '주제 없이' 0, 항목 수 그대로(새 업무·결정 없음)", (await looseN()) === 0 && (await live()) === before);
  const [hd] = await sql`SELECT topic_id FROM decisions WHERE id = ${human.id}`;
  check("사람이 고친 항목은 옮기지 않음", hd.topic_id === null);
  const [lg] = await sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE actor_user_id IS NULL)::int AS ai FROM change_log WHERE run_id = ${rd!.runId}`;
  check("바뀐 기록에 실행 ID(AI 정리로)", lg.n === eligible + 3 && lg.ai === lg.n, JSON.stringify(lg));
  const b1 = (await api("GET", `/api/teams/${T}/board`, L)).body.data as { topics: unknown[]; runs: { id: string }[]; unlinkedNames: string[]; uploads: { id: string }[] };
  check("팀 현황: 주제 3개, 되돌릴 실행 1개, 다시 정리할 업로드 1개", b1.topics.length === 3 && b1.runs[0]?.id === rd!.runId && b1.uploads.length === 1);
  check("팀 현황: 연결 안 된 대화 속 이름(이름만, 메시지 수 없음)", b1.unlinkedNames.includes("정민재") && !JSON.stringify(b1.unlinkedNames).match(/\d/));
  const rv = await api("POST", `/api/teams/${T}/runs`, L, { runId: rd!.runId });
  check("이번 다시 묶기 되돌리기 → 다시 '주제 없이', 새 주제 숨김", rv.http === 200 && (await looseN()) === eligible && !(await sql`SELECT 1 FROM topics WHERE team_id = ${T} AND reverted_at IS NULL`).length, rv.body.message);
  check("같은 실행 두 번 되돌리기 → 409", (await api("POST", `/api/teams/${T}/runs`, L, { runId: rd!.runId })).http === 409);

  // [이 대화 다시 정리하기]
  const ra = await api("POST", `/api/teams/${T}/reanalyze`, L, { uploadId });
  const rad = ra.body.data as { runId: string; uploadId: string; hidden: number; messages: number } | null;
  // P8: 다시 정리는 AI가 바로 반영한 논의 흐름만 숨기고, 사람이 승인한 업무·결정과 사람이 고친 항목은 그대로 둔다
  check("다시 정리 → 201, AI가 바로 반영한 논의만 숨김, 메시지 분석 표시 풀림", ra.http === 201 && rad?.hidden === notes0 && (await live()) === before - notes0
    && (await sql`SELECT count(*)::int AS n FROM chat_messages WHERE upload_id = ${uploadId} AND analyzed_at IS NULL`)[0].n === rad!.messages, `${JSON.stringify(rad)} live ${await live()}/${before}`);
  check("사람이 승인한 업무·결정, 사람이 고친 항목은 다시 정리해도 남음", !!(await sql`SELECT 1 FROM decisions WHERE id = ${human.id} AND reverted_at IS NULL`).length
    && (await sql`SELECT count(*)::int AS n FROM tasks WHERE team_id = ${T} AND reverted_at IS NULL`)[0].n === 5);
  const p2 = await api("POST", `/api/uploads/${rad!.uploadId}/plan`, L);
  check("정리용 업로드가 원래 메시지로 묶음을 만듦", p2.http === 200 && (p2.body.data?.total as number) >= 1, JSON.stringify(p2.body.data).slice(0, 100));
  const b2 = await api("POST", "/api/dev/batch", L, { uploadId: rad!.uploadId, response: fixture });
  check("다시 정리 결과: 논의는 새 업로드로 바로, 업무·결정은 반영 대기(새 업무 0)", b2.body.data?.stage === "done" && (await notesN(rad!.uploadId)) > 0
    && (await sql`SELECT count(*)::int AS n FROM tasks WHERE upload_id = ${rad!.uploadId}`)[0].n === 0);
  check("같은 파일을 다시 건네도 여전히 '이미 건넨 파일'", (await api("POST", `/api/teams/${T}/uploads`, L, form("a.csv", readFileSync("tests/fixtures/kakao-mac-a.csv")))).http === 409);
  const rv2 = await api("POST", `/api/teams/${T}/runs`, L, { runId: rad!.runId });
  const newLive = (await notesN(rad!.uploadId)) + (await sql`SELECT count(*)::int AS n FROM extractions WHERE upload_id = ${rad!.uploadId} AND status = 'pending'`)[0].n;
  check("이번 다시 정리 되돌리기 → 새 정리 숨김·새 대기 후보 닫힘, 예전 정리 다시 보임", rv2.http === 200 && newLive === 0 && (await live()) === before, `${rv2.body.message} live ${await live()}/${before}`);
  check("다른 팀 업로드 다시 정리 → 404", (await api("POST", `/api/teams/${T}/reanalyze`, L, { uploadId: "00000000-0000-4000-8000-000000000000" })).http === 404);

  // 대화 속 이름 연결 → 담당자 채우기
  const [tk] = await sql`INSERT INTO tasks (team_id, title, status, origin, assignee_alias) VALUES (${T}, '인터뷰 섭외', 'needs_check', 'ai', '정민재') RETURNING id`;
  await sql`INSERT INTO clarifications (team_id, task_id, field, reason) VALUES (${T}, ${tk.id}, 'assignee', 'unknown_name')`;
  const bt = (await api("GET", `/api/teams/${T}/board`, L)).body.data as { tasks: { id: string; assigneeAlias: string | null }[] };
  check("팀 현황 업무에 연결 안 된 담당 이름", bt.tasks.find((t) => t.id === tk.id)?.assigneeAlias === "정민재");
  const al = await api("POST", `/api/teams/${T}/aliases`, L, { mappings: [{ chatName: "정민재", memberId: M }] });
  const [after] = await sql`SELECT assignee_user_id, status, edited_by FROM tasks WHERE id = ${tk.id}`;
  const [cl] = await sql`SELECT status FROM clarifications WHERE task_id = ${tk.id}`;
  check("이름 연결 → 그 이름이 맡은 일 담당자 채움·확인 필요 닫힘·고친 사람 기록", al.http === 200 && al.body.data?.filled === 1 && after.assignee_user_id === M && after.status === "planned" && after.edited_by === L && cl.status === "answered", al.body.message);
  check("연결한 이름은 '연결 안 된 이름'에서 빠짐", !((await api("GET", `/api/teams/${T}/board`, L)).body.data as { unlinkedNames: string[] }).unlinkedNames.includes("정민재"));
  check("팀원이 아닌 사람에게 연결 → 400", (await api("POST", `/api/teams/${T}/aliases`, L, { mappings: [{ chatName: "박서준", memberId: O }] })).http === 400);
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

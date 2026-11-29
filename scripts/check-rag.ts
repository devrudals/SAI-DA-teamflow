// 12단계 의미 검색 점검(실제 임베딩 사용: 약 6번 요청, 무료 모델 0원). 사용법: npm run dev 를 켠 뒤 `npm run check:rag`
// 가상 대화 30묶음(tests/fixtures/kakao-mac-rag.csv)으로 팀 A를, 다른 가상 대화로 팀 B를 만들어 검색하고 끝나면 지운다.
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const post = async (u: string, path: string, body: unknown | FormData) => {
  const isForm = body instanceof FormData;
  const r = await fetch(BASE + path, { method: "POST", headers: { cookie: cookie(u), ...(isForm ? {} : { "content-type": "application/json" }) }, body: isForm ? body : JSON.stringify(body) });
  return { http: r.status, body: (await r.json()) as { data: Record<string, unknown>; message: string } };
};
const upload = async (u: string, team: string, f: string) => {
  const d = new FormData();
  d.append("file", new Blob([readFileSync(`tests/fixtures/${f}`)]), f);
  await post(u, `/api/teams/${team}/uploads`, d);
};

const A = await mk("검색테스트A"); const B = await mk("검색테스트B");
const ta = (await post(A, "/api/teams", { name: "검색 팀 A", startDate: "2026-11-01", endDate: "2026-12-12" })).body.data.id as string;
const tb = (await post(B, "/api/teams", { name: "검색 팀 B", startDate: "2026-11-01", endDate: "2026-12-12" })).body.data.id as string;
let requests = 0;
let tokens = 0;
try {
  await upload(A, ta, "kakao-mac-rag.csv");
  await upload(B, tb, "kakao-mac-a.csv");
  await upload(B, tb, "kakao-mac-b.csv");
  // AI 분석은 하지 않고(무료 한도 절약) 분석된 것으로 표시만 한다
  await sql`UPDATE chat_messages SET analyzed_at = now() WHERE team_id = ANY(${[ta, tb]})`;

  const ia = await post(A, "/api/dev/rag", { teamId: ta, action: "index" });
  requests++;
  tokens += Number(ia.body.data?.tokens ?? 0);
  check("팀 A: 30묶음 문서 30개 만듦(요청 1번)", ia.http === 200 && ia.body.data.created === 30 && ia.body.data.segments === 30, JSON.stringify(ia.body.data ?? ia.body.message));
  const again = await post(A, "/api/dev/rag", { teamId: ta, action: "index" });
  check("다시 만들기: 같은 텍스트는 다시 임베딩 안 함(요청 0번)", again.body.data.created === 0 && again.body.data.skipped === 30 && again.body.data.tokens === 0);
  const ib = await post(B, "/api/dev/rag", { teamId: tb, action: "index" });
  requests++;
  tokens += Number(ib.body.data?.tokens ?? 0);
  check("팀 B: 문서 만듦", ib.http === 200 && Number(ib.body.data.created) > 0, JSON.stringify(ib.body.data));
  const [{ dims }] = await sql`SELECT vector_dims(embedding) AS dims FROM segment_docs WHERE team_id = ${ta} LIMIT 1`;
  check("저장된 벡터 차원 4096", dims === 4096);

  // 의미가 비슷한 질문(대화에 쓰인 단어와 다르게 물음) → 기대 묶음이 상위 5개 안에
  const cases: [string, string][] = [
    ["발표를 몇 사람이 맡을지 얘기한 적 있어?", "발표는 한 명이 할까요"],
    ["교수님 만나러 가는 약속", "교수님 면담"],
    ["포스터 뽑는 데 돈 얼마나 들어?", "인쇄하면 돈이"],
    ["화면에 쓸 글씨체 정했어?", "프리텐다드"],
  ];
  for (const [q, expect] of cases) {
    const r = await post(A, "/api/dev/rag", { teamId: ta, action: "search", query: q });
    requests++;
    tokens += Number(r.body.data?.tokens ?? 0);
    const segs = (r.body.data?.segments ?? []) as { teamId: string; similarity: number; messageIds: string[] }[];
    const texts = await Promise.all(segs.map(async (s) => (await sql`SELECT string_agg(content, ' / ') AS t FROM chat_messages WHERE id = ANY(${s.messageIds})`)[0].t as string));
    const rank = texts.findIndex((t) => t.includes(expect)) + 1;
    check(`"${q}" → 기대 묶음 상위 5개 안`, r.http === 200 && rank >= 1, `순위 ${rank || "없음"} · 1위 유사도 ${segs[0]?.similarity} · 1위 "${texts[0]?.slice(0, 30)}"`);
    check(`  └ 결과는 모두 팀 A, 5개`, segs.length === 5 && segs.every((s) => s.teamId === ta));
  }
  // 팀 B에도 '발표 한 명/둘' 대화가 있지만 팀 A 검색에 섞이지 않아야 함(위에서 teamId 확인) + 팀 B 사람은 팀 A 검색 불가
  check("다른 팀 사람이 팀 A 검색 → 403(임베딩 요청 없음)", (await post(B, "/api/dev/rag", { teamId: ta, action: "search", query: "발표" })).http === 403);
  const [{ mixed }] = await sql`SELECT count(*)::int AS mixed FROM segment_docs d WHERE d.team_id = ${ta} AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = ANY(d.message_ids) AND m.team_id <> ${ta})`;
  check("팀 A 문서에 다른 팀 메시지가 섞이지 않음(DB)", mixed === 0);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ANY(${[ta, tb]})`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B]}) AND kakao_id < 0`;
  const [{ left }] = await sql`SELECT count(*)::int AS left FROM segment_docs WHERE team_id = ANY(${[ta, tb]})`;
  check("테스트 데이터 정리(문서 0개)", left === 0);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
console.log(`\n임베딩 요청 약 ${requests}번 · 입력 토큰 ${tokens}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

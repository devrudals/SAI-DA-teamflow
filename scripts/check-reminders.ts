// 10단계 통합 점검(AI 호출 없음): 팀 공지는 모두에게, 개인 요청·리마인드는 받는 사람에게만, 사람당 하루 1회, 여러 번 실행해도 같음.
// 사용법: npm run dev 를 켠 뒤 `npm run check:reminders`. 테스트 사용자 7명·팀 1개를 만들고 끝나면 ID로 지운다.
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
async function api(method: string, path: string, c: string, body?: unknown) {
  const res = await fetch(BASE + path, { method, headers: { cookie: c, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { http: res.status, text, body: JSON.parse(text) as { status: string; data: Record<string, unknown> | null; message: string } };
}
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const kst = (add = 0) => new Date(Date.now() + 9 * 3600_000 + add * 86_400_000).toISOString().slice(0, 10);

const L = await mk("팀장테스트"); const M1 = await mk("하나테스트"); const M2 = await mk("두리테스트");
const M3 = await mk("세찌테스트"); const M4 = await mk("연결안됨테스트"); const O = await mk("외부인테스트");
await sql`UPDATE users SET participation_requests_enabled = false WHERE id = ${M3}`;
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('리마인드 테스트 팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES
  (${T}, ${L}, 'leader', now(), '{팀장이}'), (${T}, ${M1}, 'member', now(), '{하나}'), (${T}, ${M2}, 'member', now(), '{두리}'),
  (${T}, ${M3}, 'member', now(), '{세찌}'), (${T}, ${M4}, 'member', now(), '{}')`;
// 논의 묶음: 12개, 팀장이·하나 두 명, 질문 포함, 방금 분석됨
const base = Date.now() - 3 * 3600_000;
const ids: string[] = [];
for (let i = 0; i < 12; i++) {
  const [who, uid] = i % 2 ? ["하나", M1] : ["팀장이", L];
  const [m] = await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, member_user_id, content, dedupe_key, analyzed_at)
    VALUES (${T}, ${new Date(base + i * 60_000).toISOString()}, ${who}, ${uid}, ${i === 0 ? "발표는 몇 명이 할까요?" : `의견 ${i}`}, ${`rem-${i}`}, now()) RETURNING id`;
  ids.push(m.id as string);
}
// 짧은 묶음(2시간 뒤, 5개) — 기준 미달
for (let i = 0; i < 5; i++) {
  await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, member_user_id, content, dedupe_key, analyzed_at)
    VALUES (${T}, ${new Date(base + 2 * 3600_000 + i * 60_000).toISOString()}, '팀장이', ${L}, ${`짧은 ${i}?`}, ${`rem-s-${i}`}, now())`;
}
await sql`INSERT INTO extractions (team_id, kind, content, evidence_message_ids) VALUES (${T}, 'topic', ${JSON.stringify({ summary: "발표 방식" })}, ${[ids[0]]})`;
// 업무: 오늘 마감(M1), 내일 마감(담당 없음), 5일 뒤(M2), 오늘 마감이지만 완료
await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status) VALUES
  (${T}, '오늘 마감 업무', ${M1}, ${kst(0)}, 'in_progress'), (${T}, '내일 마감 업무', NULL, ${kst(1)}, 'needs_check'),
  (${T}, '나중 업무', ${M2}, ${kst(5)}, 'planned'), (${T}, '끝난 업무', ${M1}, ${kst(0)}, 'done')`;

const nudgesOf = async (u: string) => (await api("GET", "/api/nudges", cookie(u))).body.data?.items as { kind: string; topic: string }[];
try {
  const run1 = await api("POST", "/api/dev/cron", cookie(L));
  const d1 = run1.body.data as { daily: { notices: number; deadlineNudges: number }; participationCreated: number };
  check("Cron 수동 실행(개발용)", run1.http === 200, run1.body.message);
  check("팀 공지 2개(오늘 D-day + 내일 D-1, 완료·나중 업무 제외)", d1.daily.notices === 2, JSON.stringify(d1.daily));
  check("개인 마감 리마인드 1개(담당자 있는 오늘 마감만)", d1.daily.deadlineNudges === 1);
  check("참여 요청 1명(연결됐고 말하지 않았고 켜 둔 사람만)", d1.participationCreated === 1, `${d1.participationCreated}`);

  // 팀 공지: 팀원 모두에게
  for (const [n, u] of [["팀장", L], ["하나", M1], ["연결 안 된 팀원", M4]] as const) {
    const r = await api("GET", `/api/teams/${T}/notices`, cookie(u));
    check(`팀 공지가 ${n}에게 보임`, r.http === 200 && (r.body.data?.items as unknown[]).length === 2);
  }
  check("외부인은 팀 공지 못 봄(403)", (await api("GET", `/api/teams/${T}/notices`, cookie(O))).http === 403);

  // 개인: 받는 사람에게만
  const n2 = await nudgesOf(M2);
  check("두리(말 안 함) → 참여 요청 1개, 주제 '발표 방식'", n2.length === 1 && n2[0].kind === "opinion_request" && n2[0].topic === "발표 방식");
  const n1 = await nudgesOf(M1);
  check("하나(말함, 오늘 마감 담당) → 마감 리마인드만", n1.length === 1 && n1[0].kind === "deadline_reminder");
  check("팀장 → 개인 요청 없음(다른 사람이 받은 것도 안 보임)", (await nudgesOf(L)).length === 0);
  check("세찌(참여 요청 끔) → 없음", (await nudgesOf(M3)).length === 0);
  check("연결 안 된 팀원 → 없음(추측 안 함)", (await nudgesOf(M4)).length === 0);
  check("외부인 → 없음", (await nudgesOf(O)).length === 0);
  const leaderViews = [await api("GET", `/api/teams/${T}/notices`, cookie(L)), await api("GET", `/api/teams/${T}/tasks`, cookie(L)), await api("GET", `/api/teams/${T}/extractions`, cookie(L))];
  // (두리는 '나중 업무'의 담당자라 업무 목록에 이름이 나오는 것은 정상 — 참여 요청의 흔적(요청 ID·문구)이 없는지 본다)
  const [nz] = await sql`SELECT id, body FROM nudges WHERE recipient_user_id = ${M2} AND kind = 'opinion_request'`;
  check("팀장 화면 API 어디에도 참여 요청 흔적(요청 ID·문구) 없음", leaderViews.every((v) => !v.text.includes(nz.id as string) && !v.text.includes("아직 의견을 남기지 않았어요") && !/"kind":"opinion_request"/.test(v.text)));

  // 여러 번 실행해도 같음 + 사람당 하루 1회
  const run2 = await api("POST", "/api/dev/cron", cookie(L));
  const d2 = run2.body.data as { daily: { notices: number; deadlineNudges: number }; participationCreated: number };
  check("다시 실행: 새 공지·리마인드·참여 요청 0개(중복 없음)", d2.daily.notices === 0 && d2.daily.deadlineNudges === 0 && d2.participationCreated === 0, JSON.stringify(d2));
  const [{ c }] = await sql`SELECT count(*)::int AS c FROM notices WHERE team_id = ${T}`;
  check("DB의 팀 공지는 여전히 2개", c === 2);
  // 새 논의 묶음이 또 있어도 두리는 오늘 이미 받았으므로 더 안 받음
  for (let i = 0; i < 10; i++) {
    const [who, uid] = i % 2 ? ["하나", M1] : ["팀장이", L];
    await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, member_user_id, content, dedupe_key, analyzed_at)
      VALUES (${T}, ${new Date(base + 5 * 3600_000 + i * 60_000).toISOString()}, ${who}, ${uid}, ${i === 0 ? "투표할까요?" : `또 ${i}`}, ${`rem-2-${i}`}, now())`;
  }
  await api("POST", "/api/dev/cron", cookie(L));
  check("새 논의가 있어도 사람당 하루 1회(두리 참여 요청 여전히 1개)", (await nudgesOf(M2)).filter((x) => x.kind === "opinion_request").length === 1);

  // 카톡: 테스트 사용자는 카카오 토큰이 없어 건너뜀으로 기록(웹 편지함에는 있음)
  const logs = await sql`SELECT result, error_code FROM notification_log WHERE user_id = ANY(${[M1, M2]}) AND kind = 'nudge'`;
  check("카톡은 토큰 없으면 건너뜀 기록(웹에는 전달)", logs.length > 0 && logs.every((l) => l.result === "skipped" && l.error_code === "no_token"));

  // 팀장 공지
  check("팀장이 전체 의견 요청 올리기", (await api("POST", `/api/teams/${T}/notices`, cookie(L), { kind: "opinion_request", title: "설문 채널 의견 주세요" })).http === 201);
  check("팀원은 팀 공지 못 올림(403)", (await api("POST", `/api/teams/${T}/notices`, cookie(M1), { kind: "notice", title: "x" })).http === 403);

  // 설정: 참여 요청 끄기(카카오 토큰 없어도 가능)
  const st = await api("POST", "/api/settings/notify", cookie(M2), { participationRequests: false });
  const [u2] = await sql`SELECT participation_requests_enabled FROM users WHERE id = ${M2}`;
  check("설정에서 참여 요청 끄기", st.http === 200 && u2.participation_requests_enabled === false);

  // 실제 Cron 경로(모든 팀 대상) — 다른 팀이 없을 때만 실행
  const [{ others }] = await sql`SELECT count(*)::int AS others FROM teams WHERE id <> ${T}`;
  if (others === 0 && env.CRON_SECRET) {
    const cr = await fetch(`${BASE}/api/cron/reminders`, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } }).then((r) => r.json()) as { status: string; data: { notices: number } };
    check("실제 Cron 경로(CRON_SECRET) 실행, 이미 만든 공지는 다시 안 만듦", cr.status === "ok" && cr.data.notices === 0);
  } else {
    check("실제 Cron 경로는 다른 팀이 있어 건너뜀", true, `다른 팀 ${others}개`);
  }
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, M1, M2, M3, M4, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[L, M1, M2, M3, M4, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

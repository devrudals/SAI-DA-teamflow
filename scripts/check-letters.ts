// 9단계 편지 통합 점검(실제 AI 호출 없음 — 초안은 DB에 직접 넣는다): 원문 보호, 승인 전 미전달, 익명, 읽음 정보 없음, 발송 상한, 보류 정책. P10: 말투 값·교수님께 보낼 글 권한·저장 안 함.
// 사용법: npm run dev 를 켠 뒤 `npm run check:letters`. 테스트 사용자 4명·팀 1개를 만들고 끝나면 ID로 지운다.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";
import { encrypt } from "../lib/crypto/aes.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const KEY = Buffer.from(env.TOKEN_ENCRYPTION_KEY!, "base64");
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });
async function api(method: string, path: string, c: string, body?: unknown) {
  const res = await fetch(BASE + path, { method, headers: { cookie: c, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { http: res.status, text, body: JSON.parse(text) as { status: string; data: Record<string, unknown> | null; message: string } };
}
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;

const A = await newUser("보내는사람테스트");
const B = await newUser("받는사람테스트");
const Cm = await newUser("다른팀원테스트");
const O = await newUser("외부인테스트");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('편지 테스트 팀', ${A}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role) VALUES (${T}, ${A}, 'leader'), (${T}, ${B}, 'member'), (${T}, ${Cm}, 'member')`;
const ORIGINAL = "조사 자료 아직도 안 올렸어요? 내일까지 안 주면 저 발표 준비 못 해요.";
const draft = async (o: { to: string | null; anonymous?: boolean; risk?: boolean; softened?: string }) => {
  const id = randomUUID();
  await sql`
    INSERT INTO letters (id, team_id, sender_user_id, recipient_user_id, original_enc, softened, changes, kept_requests, anonymous, risk_flag, risk_reason)
    VALUES (${id}, ${T}, ${A}, ${o.to}, ${encrypt(KEY, ORIGINAL, `letter:${id}:original`)}, ${o.softened ?? "조사 자료를 내일까지 올려 주시면 발표 준비에 도움이 될 것 같아요."},
            '[]', '["조사 자료 공유","마감: 내일"]', ${o.anonymous ?? true}, ${o.risk ?? false}, ${o.risk ? "테스트용 위험 표시" : null})`;
  return id;
};

try {
  const d1 = await draft({ to: B });
  // 원문 보호
  const own = await api("GET", `/api/letters/${d1}`, cookie(A));
  check("보낸 사람은 원문을 볼 수 있음", own.http === 200 && own.body.data?.original === ORIGINAL);
  check("받는 사람은 초안·원문 조회 불가(404)", (await api("GET", `/api/letters/${d1}`, cookie(B))).http === 404);
  check("외부인 조회 불가(404)", (await api("GET", `/api/letters/${d1}`, cookie(O))).http === 404);
  const [raw] = await sql`SELECT original_enc FROM letters WHERE id = ${d1}`;
  check("DB의 원문은 암호문(평문 없음)", !String(raw.original_enc).includes("조사 자료") && String(raw.original_enc).startsWith("v1."));
  const sentB = await api("GET", "/api/letters/sent", cookie(B));
  check("받는 사람의 '보낸 편지'에 남의 원문 없음", !sentB.text.includes("조사 자료 아직도"));

  // 승인 전에는 전달 안 됨
  check("보내기 전 받는 사람 편지함 0개", ((await api("GET", "/api/letters/inbox", cookie(B))).body.data?.items as unknown[]).length === 0);
  check("승인(confirm) 없이 보내기 → 400", (await api("POST", `/api/letters/${d1}/send`, cookie(A), {})).http === 400);
  check("다른 사람이 보내기 → 404", (await api("POST", `/api/letters/${d1}/send`, cookie(B), { confirm: true })).http === 404);

  // 순화본 직접 고치기 → 경고 다시 계산
  const ed = await api("PATCH", `/api/letters/${d1}`, cookie(A), { softened: "조사 자료를 곧 올려 주세요." });
  check("순화본 수정 시 빠진 마감 경고", ed.http === 200 && (ed.body.data?.warnings as string[]).some((w) => w.includes("내일")));
  await api("PATCH", `/api/letters/${d1}`, cookie(A), { softened: "조사 자료를 내일까지 올려 주시면 발표 준비에 도움이 될 것 같아요." });

  // 보내기
  const s1 = await api("POST", `/api/letters/${d1}/send`, cookie(A), { confirm: true });
  check("보낸 사람이 승인 후 보내기 → 200", s1.http === 200, s1.body.message);
  const inB = await api("GET", "/api/letters/inbox", cookie(B));
  const itemsB = inB.body.data?.items as { softened: string; senderLabel: string }[];
  check("받는 사람 편지함에 순화본 1개", itemsB.length === 1 && itemsB[0].softened.includes("내일까지"));
  check("익명 편지: 보낸 사람 '익명', 응답에 보낸 사람 ID·닉네임 없음", itemsB[0].senderLabel === "익명" && !inB.text.includes(A) && !inB.text.includes("보내는사람테스트"));
  check("받는 사람 응답에 원문 없음", !inB.text.includes("아직도 안 올렸어요"));
  check("읽음 관련 필드 없음", !/"(read|seen|opened|readAt|isRead)"/i.test(inB.text));
  check("다른 팀원 편지함에는 없음", ((await api("GET", "/api/letters/inbox", cookie(Cm))).body.data?.items as unknown[]).length === 0);
  check("보낸 사람 자신의 편지함에는 없음", ((await api("GET", "/api/letters/inbox", cookie(A))).body.data?.items as unknown[]).length === 0);
  const sentA = await api("GET", "/api/letters/sent", cookie(A));
  check("보낸 편지에 원문·읽음 정보 없음 확인", sentA.text.includes(ORIGINAL) && !/"(read|seen|opened|readAt|isRead)"/i.test(sentA.text));
  check("이미 보낸 편지 다시 보내기 → 409", (await api("POST", `/api/letters/${d1}/send`, cookie(A), { confirm: true })).http === 409);

  // 카톡 알림: 받는 사람(카카오 토큰 없음) → 건너뜀으로 기록, 알림 문구에 편지 내용 없음(도구가 고정 문구만 사용)
  const [log] = await sql`SELECT kind, result, error_code FROM notification_log WHERE user_id = ${B} ORDER BY id DESC LIMIT 1`;
  check("받는 사람 알림 기록(토큰 없음 → skipped)", log?.kind === "letter" && log.result === "skipped" && log.error_code === "no_token");

  // 발송 상한: 같은 사람에게 10분 안에 또
  const d2 = await draft({ to: B });
  check("같은 사람에게 10분 안에 또 보내기 → 429", (await api("POST", `/api/letters/${d2}/send`, cookie(A), { confirm: true })).http === 429);

  // 팀 전체·실명
  const d3 = await draft({ to: null, anonymous: false });
  check("팀 전체 실명 편지 보내기", (await api("POST", `/api/letters/${d3}/send`, cookie(A), { confirm: true })).http === 200);
  const inC = (await api("GET", "/api/letters/inbox", cookie(Cm))).body.data?.items as { toTeam: boolean; senderLabel: string }[];
  check("팀 전체 편지: 다른 팀원도 받음, 실명 표시", inC.length === 1 && inC[0].toTeam && inC[0].senderLabel === "보내는사람테스트");
  check("외부인 편지함에는 없음", ((await api("GET", "/api/letters/inbox", cookie(O))).body.data?.items as unknown[]).length === 0);

  // 보류 정책(심각한 내용)
  const d4 = await draft({ to: Cm, risk: true });
  const r4 = await api("GET", `/api/letters/${d4}`, cookie(A));
  check("위험 표시 초안에 보류 정책 안내 포함", (r4.body.data?.risk as { flagged: boolean; policy: { choices: { proceed: string } } }).policy?.choices.proceed === "그래도 다듬기");
  const s4 = await api("POST", `/api/letters/${d4}/send`, cookie(A), { confirm: true });
  check("안내 확인 없이 보내기 → 409", s4.http === 409 && (s4.body.data as { needsRiskAcknowledge?: boolean })?.needsRiskAcknowledge === true);
  check("'그래도 다듬기' 확인 후 보내기 → 200", (await api("POST", `/api/letters/${d4}/send`, cookie(A), { confirm: true, riskAcknowledged: true })).http === 200);

  // 보내지 않기
  const d5 = await draft({ to: Cm });
  check("보내지 않기 → 200", (await api("POST", `/api/letters/${d5}/hold`, cookie(A))).http === 200);
  check("보내지 않은 편지는 보낼 수 없음 → 409", (await api("POST", `/api/letters/${d5}/send`, cookie(A), { confirm: true })).http === 409);
  // P5 편지 모드: 카드에서 받는 사람·익명 바꾸기(보낸 사람만), 다른 계정 2개로 원문·초안 비공개, 익명 편지에 보낸 사람 정보 없음
  const d6 = await draft({ to: Cm, anonymous: false });
  check("다른 계정(B)이 초안 받는 사람 바꾸기 → 404", (await api("PATCH", `/api/letters/${d6}`, cookie(B), { recipient: { type: "team" } })).http === 404);
  check("다른 계정(외부인)이 초안 익명 바꾸기 → 404", (await api("PATCH", `/api/letters/${d6}`, cookie(O), { anonymous: true })).http === 404);
  check("받는 사람(C)도 보내기 전 초안·원문 조회 불가(404)", (await api("GET", `/api/letters/${d6}`, cookie(Cm))).http === 404);
  check("받는 사람을 나 자신으로 → 400", (await api("PATCH", `/api/letters/${d6}`, cookie(A), { recipient: { type: "member", memberId: A } })).http === 400);
  check("받는 사람을 팀 밖 사람으로 → 400", (await api("PATCH", `/api/letters/${d6}`, cookie(A), { recipient: { type: "member", memberId: O } })).http === 400);
  check("바꿀 내용 없이 → 400", (await api("PATCH", `/api/letters/${d6}`, cookie(A), {})).http === 400);
  const sw = await api("PATCH", `/api/letters/${d6}`, cookie(A), { recipient: { type: "member", memberId: B }, anonymous: true });
  check("보낸 사람이 카드에서 받는 사람(B)·익명 켜기", sw.http === 200 && sw.body.data?.anonymous === true && sw.body.data?.recipientNickname === "받는사람테스트" && sw.body.data?.original === ORIGINAL);
  await sql`UPDATE letters SET sent_at = now() - interval '1 hour' WHERE sender_user_id = ${A} AND status = 'sent'`; // 같은 사람 10분 상한을 이 점검에서만 넘김
  check("바꾼 뒤 보내기 → 200", (await api("POST", `/api/letters/${d6}/send`, cookie(A), { confirm: true })).http === 200);
  const inB2 = await api("GET", "/api/letters/inbox", cookie(B));
  const mine = (inB2.body.data?.items as { id: string; senderLabel: string }[]).find((x) => x.id === d6);
  // (B의 편지함에는 앞에서 보낸 '팀 전체 실명 편지'가 있어 실명이 보이는 게 맞으므로, 이 익명 편지 항목만 본다)
  const item = JSON.stringify(mine ?? {});
  check("익명으로 바꾼 편지: 그 항목에 보낸 사람 이름·ID 없음, 응답 전체에 원문 없음", !!mine && mine.senderLabel === "익명" && !item.includes(A) && !item.includes("보내는사람테스트") && !inB2.text.includes("아직도 안 올렸어요"), item.slice(0, 120));
  const inC2 = await api("GET", "/api/letters/inbox", cookie(Cm));
  check("처음 받는 사람이던 C의 편지함에는 없음", !(inC2.body.data?.items as { id: string }[]).some((x) => x.id === d6));
  check("다른 계정(B·외부인)의 '보낸 편지'에 남의 원문 없음", !(await api("GET", "/api/letters/sent", cookie(B))).text.includes(ORIGINAL) && !(await api("GET", "/api/letters/sent", cookie(O))).text.includes(ORIGINAL));
  const [tr] = await sql`SELECT count(*)::int AS n FROM agent_traces WHERE user_id = ${A} OR question_summary LIKE ${"%아직도 안 올렸어요%"}`;
  const [cm] = await sql`SELECT (SELECT count(*) FROM chat_messages WHERE content LIKE ${"%아직도 안 올렸어요%"}) + (SELECT count(*) FROM segment_docs WHERE summary LIKE ${"%아직도 안 올렸어요%"} OR embedding_text LIKE ${"%아직도 안 올렸어요%"}) AS n`;
  check("편지 원문은 agent_traces·대화 기록·검색 문서에 없음", tr.n === 0 && Number(cm.n) === 0);
  check("편지 초안 외부 팀원에게 → 400(AI 호출 전 거부)", (await api("POST", "/api/letters/draft", cookie(A), { teamId: T, text: "안녕", recipient: { type: "member", memberId: O } })).http === 400);

  // P10 편지 옵션(AI 호출 없음 — 검증·권한에서 AI를 부르기 전에 막히는지만): 말투 값, 교수님께 보낼 글은 팀원만·저장 안 함
  const [{ n: before }] = await sql`SELECT count(*)::int AS n FROM letters WHERE team_id = ${T}`;
  check("말투 값이 아니면 초안 400", (await api("POST", "/api/letters/draft", cookie(A), { teamId: T, text: ORIGINAL, recipient: { type: "team" }, tone: "angry" })).http === 400);
  check("교수님께 보낼 글: 외부인 403(AI 부르기 전)", (await api("POST", "/api/letters/professor", cookie(O), { teamId: T, text: ORIGINAL, tone: "polite" })).http === 403);
  check("교수님께 보낼 글: 말투 값 오류·빈 글 400", (await api("POST", "/api/letters/professor", cookie(A), { teamId: T, text: ORIGINAL, tone: "angry" })).http === 400
    && (await api("POST", "/api/letters/professor", cookie(A), { teamId: T, text: " ", tone: "soft" })).http === 400);
  check("다시 다듬기 말투 값 오류 → 400", (await api("POST", `/api/letters/${randomUUID()}/soften`, cookie(A), { tone: "angry" })).http === 400);
  const [{ n: after }] = await sql`SELECT count(*)::int AS n FROM letters WHERE team_id = ${T}`;
  check("교수님께 보낼 글 요청은 편지 행을 만들지 않음", after === before, `${before} → ${after}`);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B, Cm, O]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[A, B, Cm, O]})`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

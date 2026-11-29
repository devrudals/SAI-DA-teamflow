// 13+ 개선 1단계 점검(AI·카카오 호출 없음): 초대·참여, 팀장 지정, 탈퇴(편지 보존·유일한 팀장 막기), 팀 삭제, 업로드 현황.
// 테스트 사용자에게는 카카오 토큰을 주지 않거나 만료된 가짜 토큰만 줘서 카카오에 요청이 나가지 않게 한다. 끝나면 ID로 지운다.
// 사용법: npm run dev 를 켠 뒤 `npm run check:account`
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
const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });
const users: string[] = [];
const teams: string[] = [];
const mk = async (n: string) => {
  const id = (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
  users.push(id);
  return id;
};
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
async function call(method: string, path: string, uid: string | null, body?: unknown) {
  const r = await fetch(BASE + path, { method, headers: { ...(uid ? { cookie: cookie(uid) } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { http: r.status, setCookie: r.headers.get("set-cookie") ?? "", body: (await r.json()) as { status: string; data: Record<string, unknown> & { items?: Record<string, unknown>[] }; message: string } };
}
const letter = async (team: string, from: string, to: string | null, o: { anonymous: boolean; status: "sent" | "draft" }) => {
  const id = randomUUID();
  await sql`INSERT INTO letters (id, team_id, sender_user_id, recipient_user_id, original_enc, softened, anonymous, status, sent_at)
    VALUES (${id}, ${team}, ${from}, ${to}, ${encrypt(KEY, "원문입니다", `letter:${id}:original`)}, '순화본입니다.', ${o.anonymous}, ${o.status}, ${o.status === "sent" ? new Date().toISOString() : null})`;
  return id;
};

try {
  const A = await mk("계정점검-팀장A");
  const B = await mk("계정점검-팀원B");
  const C = await mk("계정점검-외부C");
  const T = (await call("POST", "/api/teams", A, { name: "계정 점검 팀", startDate: "2026-11-01", endDate: "2026-12-12" })).body.data.id as string;
  teams.push(T);

  // 초대·참여
  const inv = await call("POST", `/api/teams/${T}/invite`, A);
  const code = inv.body.data?.inviteCode as string;
  check("초대 링크: 팀원은 코드와 /teams/new 경로를 받음", inv.http === 200 && !!code && String(inv.body.data.path).startsWith(`/teams/new?team=${T}&code=`));
  check("초대 링크: 팀원이 아니면 403", (await call("POST", `/api/teams/${T}/invite`, C)).http === 403);
  const wrong = await call("POST", `/api/teams/${T}/join`, B, { inviteCode: "wrongcode123" });
  const ghost = await call("POST", `/api/teams/${randomUUID()}/join`, B, { inviteCode: code });
  check("참여: 틀린 코드와 없는 팀은 같은 403·같은 문구(팀 존재를 알려 주지 않음)", wrong.http === 403 && ghost.http === 403 && wrong.body.message === ghost.body.message);
  const j1 = await call("POST", `/api/teams/${T}/join`, B, { inviteCode: code });
  const j2 = await call("POST", `/api/teams/${T}/join`, B, { inviteCode: code });
  const [bRow] = await sql`SELECT role, consented_at FROM team_members WHERE team_id = ${T} AND user_id = ${B}`;
  check("참여: 맞는 코드 → 팀원(member), 분석 동의는 자동으로 안 함", j1.http === 200 && j1.body.data.joined === true && bRow?.role === "member" && bRow.consented_at === null);
  check("참여: 두 번째는 '이미 팀원'", j2.http === 200 && j2.body.data.joined === false);
  check("새 링크로 바꾸기: 팀원은 403", (await call("POST", `/api/teams/${T}/invite`, B, { rotate: true })).http === 403);
  const rot = await call("POST", `/api/teams/${T}/invite`, A, { rotate: true });
  check("새 링크로 바꾸기: 팀장은 새 코드, 예전 코드로는 못 들어옴", rot.http === 200 && rot.body.data.inviteCode !== code && (await call("POST", `/api/teams/${T}/join`, C, { inviteCode: code })).http === 403);

  // 팀 정보·업로드 현황
  const info = await call("GET", `/api/teams/${T}`, B);
  check("팀 정보: 팀원은 데이터 수를 봄, 외부인은 403", info.http === 200 && (info.body.data.counts as { members: number }).members === 2 && (await call("GET", `/api/teams/${T}`, C)).http === 403);
  const up = await call("GET", `/api/teams/${T}/uploads`, B);
  check("업로드 현황: 새 팀은 업로드 0개·미분석 0개, 외부인은 403", up.http === 200 && up.body.data.items?.length === 0 && up.body.data.unanalyzed === 0 && (await call("GET", `/api/teams/${T}/uploads`, C)).http === 403);

  // 탈퇴 막기: A가 유일한 팀장
  const pv = await call("GET", "/api/me/deletion", A);
  check("탈퇴 미리보기: 유일한 팀장인 팀을 알려 줌", pv.http === 200 && (pv.body.data.blockingTeams as { id: string }[]).some((t) => t.id === T));
  check("탈퇴: 확인 표시 없이 보내면 400", (await call("DELETE", "/api/me", A, {})).http === 400);
  const blocked = await call("DELETE", "/api/me", A, { confirm: true });
  check("탈퇴: 유일한 팀장이면 409(계정 그대로)", blocked.http === 409 && (await sql`SELECT 1 FROM users WHERE id = ${A}`).length === 1);

  // 팀장 지정
  check("팀장 지정: 팀원은 403", (await call("PATCH", `/api/teams/${T}/members`, B, { userId: B, role: "leader" })).http === 403);
  check("팀장 지정: 팀원이 아닌 사람은 404", (await call("PATCH", `/api/teams/${T}/members`, A, { userId: C, role: "leader" })).http === 404);
  const pr = await call("PATCH", `/api/teams/${T}/members`, A, { userId: B, role: "leader" });
  check("팀장 지정: 팀장이 B를 팀장으로", pr.http === 200 && (await sql`SELECT role FROM team_members WHERE team_id = ${T} AND user_id = ${B}`)[0].role === "leader");

  // 탈퇴 준비: A가 보낸 편지(전달 실명·전달 익명·팀 전체·초안), A가 받은 편지, A의 대화 메시지·공지·만료된 카카오 토큰
  const sentNamed = await letter(T, A, B, { anonymous: false, status: "sent" });
  const sentAnon = await letter(T, A, B, { anonymous: true, status: "sent" });
  const sentTeam = await letter(T, A, null, { anonymous: false, status: "sent" });
  const draft = await letter(T, A, B, { anonymous: true, status: "draft" });
  const toA = await letter(T, B, A, { anonymous: true, status: "sent" });
  const [msg] = await sql`INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key, member_user_id) VALUES (${T}, now(), '팀장A', '제가 발표할게요', ${`acc-${randomUUID()}`}, ${A}) RETURNING id`;
  await call("POST", `/api/teams/${T}/notices`, A, { kind: "notice", title: "A가 쓴 공지", body: "" });
  await sql`INSERT INTO kakao_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, scopes)
    VALUES (${A}, ${encrypt(KEY, "fake-access", `kakao:${A}:access`)}, ${encrypt(KEY, "fake-refresh", `kakao:${A}:refresh`)}, '2000-01-01T00:00:00Z', '2000-01-02T00:00:00Z', '{profile_nickname}')`;
  const pv2 = (await call("GET", "/api/me/deletion", A)).body.data;
  check("탈퇴 미리보기: 원문 4통·전달 3통·받은 1통·연결된 메시지 1개·카카오 연결", pv2.letterOriginals === 4 && pv2.deliveredLetters === 3 && pv2.receivedLetters === 1 && pv2.linkedMessages === 1 && pv2.kakaoConnected === true && (pv2.blockingTeams as unknown[]).length === 0, JSON.stringify(pv2));

  const del = await call("DELETE", "/api/me", A, { confirm: true });
  check("탈퇴: 성공, 세션 쿠키 지움, 카카오 끊기는 실패로 알려 줌(만료된 가짜 토큰 — 카카오에 요청 안 나감)", del.http === 200 && /saida_session=;/.test(del.setCookie) && del.body.data.unlink === "failed" && /연결된 서비스 관리/.test(del.body.message), `${del.http} ${del.body.data?.unlink}`);
  check("탈퇴 뒤: 같은 쿠키로 /api/me → 401", (await call("GET", "/api/me", A)).http === 401);
  const kept = await sql`SELECT id, sender_user_id, original_enc, softened FROM letters WHERE id = ANY(${[sentNamed, sentAnon, sentTeam]})`;
  check("전달된 편지 3통: 순화본은 남고 보낸 사람·원문은 비움", kept.length === 3 && kept.every((l) => l.sender_user_id === null && l.original_enc === null && l.softened === "순화본입니다."));
  check("보내지 않은 초안·A가 받은 편지는 지워짐", (await sql`SELECT 1 FROM letters WHERE id = ANY(${[draft, toA]})`).length === 0);
  const inbox = (await call("GET", "/api/letters/inbox", B)).body.data.items as { id: string; senderLabel: string }[];
  const label = (id: string) => inbox.find((l) => l.id === id)?.senderLabel;
  check("B 편지함: 실명 편지는 '탈퇴한 팀원', 익명은 '익명', 팀 전체 편지도 보임", label(sentNamed) === "탈퇴한 팀원" && label(sentAnon) === "익명" && label(sentTeam) === "탈퇴한 팀원", JSON.stringify(inbox.map((l) => l.senderLabel)));
  const [m2] = await sql`SELECT member_user_id FROM chat_messages WHERE id = ${msg.id}`;
  check("팀 대화 속 A의 메시지는 남고 연결만 끊김", !!m2 && m2.member_user_id === null);
  check("A의 카카오 토큰·팀 참여 지워짐", (await sql`SELECT 1 FROM kakao_tokens WHERE user_id = ${A}`).length === 0 && (await sql`SELECT 1 FROM team_members WHERE user_id = ${A}`).length === 0);
  const notices = (await call("GET", `/api/teams/${T}/notices`, B)).body.data.items as { title: string; author: string }[];
  check("A가 쓴 공지의 작성자는 '탈퇴한 팀원'(사이다로 보이지 않음)", notices.find((n) => n.title === "A가 쓴 공지")?.author === "탈퇴한 팀원");

  // 팀 삭제
  await call("POST", `/api/teams/${T}/join`, C, { inviteCode: rot.body.data.inviteCode });
  check("팀 삭제: 팀원은 403", (await call("DELETE", `/api/teams/${T}`, C, { confirmName: "계정 점검 팀" })).http === 403);
  check("팀 삭제: 이름이 다르면 400", (await call("DELETE", `/api/teams/${T}`, B, { confirmName: "계정 점검" })).http === 400);
  const td = await call("DELETE", `/api/teams/${T}`, B, { confirmName: "계정 점검 팀" });
  const [left] = await sql`SELECT (SELECT count(*)::int FROM chat_messages WHERE team_id = ${T}) AS m, (SELECT count(*)::int FROM letters WHERE team_id = ${T}) AS l, (SELECT count(*)::int FROM teams WHERE id = ${T}) AS t`;
  check("팀 삭제: 팀장이 이름을 맞게 입력하면 팀·대화·편지 모두 지움(계정은 남음)", td.http === 200 && left.m === 0 && left.l === 0 && left.t === 0 && (await sql`SELECT 1 FROM users WHERE id = ${C}`).length === 1);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ANY(${teams})`;
  await sql`DELETE FROM users WHERE id = ANY(${users}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${users})`;
  check("테스트 데이터 정리", n === 0);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

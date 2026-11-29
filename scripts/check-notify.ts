// 13단계 알림 대체 경로 점검(AI·카카오 호출 없음): 동의 철회·토큰 만료·알림 끔·알림 금지 시간이면 카톡은 보내지 않고 웹 편지함에만.
// 가짜 카카오 토큰(암호화된 의미 없는 값)을 가진 테스트 사용자를 만들어 보고, 끝나면 ID로 지운다. 사용법: npm run dev 를 켠 뒤 `npm run check:notify`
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
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const token = async (uid: string, o: { scopes: string[]; notify: boolean; accessExpired?: boolean; refreshExpired?: boolean; quietAllDay?: boolean }) => {
  await sql`INSERT INTO kakao_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, scopes, notify_enabled, quiet_hours_enabled, quiet_from_hour, quiet_to_hour)
    VALUES (${uid}, ${encrypt(KEY, "fake-access", `kakao:${uid}:access`)}, ${encrypt(KEY, "fake-refresh", `kakao:${uid}:refresh`)},
            ${o.accessExpired ? "2000-01-01T00:00:00Z" : "2999-01-01T00:00:00Z"}, ${o.refreshExpired ? "2000-01-02T00:00:00Z" : "2999-01-01T00:00:00Z"},
            ${o.scopes}, ${o.notify}, ${!!o.quietAllDay}, ${o.quietAllDay ? 0 : null}, ${o.quietAllDay ? 0 : null})`;
};
const testMessage = async (uid: string) => {
  const r = await fetch(`${BASE}/api/kakao/test-message`, { method: "POST", headers: { cookie: cookie(uid) } });
  return ((await r.json()) as { data: { status: string; reason?: string; message: string } }).data;
};

const S = await mk("보내는사람-알림테스트");
const U = {
  revoked: await mk("동의철회-알림테스트"),
  expired: await mk("토큰만료-알림테스트"),
  off: await mk("알림끔-알림테스트"),
  quiet: await mk("금지시간-알림테스트"),
};
await token(U.revoked, { scopes: ["profile_nickname"], notify: true });
await token(U.expired, { scopes: ["profile_nickname", "talk_message"], notify: true, accessExpired: true, refreshExpired: true });
await token(U.off, { scopes: ["profile_nickname", "talk_message"], notify: false });
await token(U.quiet, { scopes: ["profile_nickname", "talk_message"], notify: true, quietAllDay: true });
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('알림 테스트 팀', ${S}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role) SELECT ${T}, x, 'member' FROM unnest(${[S, ...Object.values(U)]}::uuid[]) AS x`;

try {
  const cases: [keyof typeof U, string, string][] = [
    ["revoked", "skipped", "no_consent"],
    ["expired", "failed", "token_expired"],
    ["off", "skipped", "notify_off"],
    ["quiet", "skipped", "quiet_hours"],
  ];
  for (const [k, status, reason] of cases) {
    const r = await testMessage(U[k]);
    check(`${k}: 카톡 ${status}/${reason}`, r.status === status && r.reason === reason, `${r.status}/${r.reason} · "${r.message}"`);
  }
  // 편지를 보내면: 카톡은 각 이유로 보내지 않고, 웹 편지함에는 들어감
  for (const k of Object.keys(U) as (keyof typeof U)[]) {
    const id = randomUUID();
    await sql`INSERT INTO letters (id, team_id, sender_user_id, recipient_user_id, original_enc, softened) VALUES (${id}, ${T}, ${S}, ${U[k]}, ${encrypt(KEY, "원문", `letter:${id}:original`)}, '테스트 순화본이에요.')`;
    const s = await fetch(`${BASE}/api/letters/${id}/send`, { method: "POST", headers: { cookie: cookie(S), "content-type": "application/json" }, body: JSON.stringify({ confirm: true }) });
    const inbox = (await fetch(`${BASE}/api/letters/inbox`, { headers: { cookie: cookie(U[k]) } }).then((x) => x.json())) as { data: { items: unknown[] } };
    const [log] = await sql`SELECT result, error_code FROM notification_log WHERE user_id = ${U[k]} AND kind = 'letter' ORDER BY id DESC LIMIT 1`;
    check(`${k}: 편지는 웹 편지함에 전달, 카톡은 안 감`, s.status === 200 && inbox.data.items.length === 1 && log?.result !== "sent", `웹 ${inbox.data.items.length}개 · 카톡 ${log?.result}/${log?.error_code}`);
  }
  const [{ sentLogs }] = await sql`SELECT count(*)::int AS "sentLogs" FROM notification_log WHERE user_id = ANY(${Object.values(U)}) AND result = 'sent'`;
  check("어느 경우에도 카톡 'sent' 기록 없음", sentLogs === 0);
  // 토큰 만료 사용자의 /api/me: 연결됨으로 보이지만 토큰 값은 응답에 없음
  const me = await fetch(`${BASE}/api/me`, { headers: { cookie: cookie(U.expired) } }).then((x) => x.text());
  check("토큰 값·암호문은 /api/me 응답에 없음", !me.includes("fake-access") && !me.includes("v1."));
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[S, ...Object.values(U)]}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[S, ...Object.values(U)]})`;
  check("테스트 데이터 정리", n === 0);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);

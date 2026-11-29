// 세션 서명·토큰 암호화·메시지 문구·알림 금지 시간 단위 테스트(가짜 값만). 사용법: npm run test:auth
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createSessionToken, verifySessionToken } from "../lib/auth/session-token.ts";
import { decrypt, encrypt } from "../lib/crypto/aes.ts";
import { buildText, inQuietHours, TEXT_TEMPLATE_MAX } from "../lib/kakao/message-text.ts";

const tests: [string, () => void][] = [];
const t = (name: string, fn: () => void) => tests.push([name, fn]);
const S = "fake-session-secret-0123456789abcdefghij";
const now = 1_800_000_000;

t("세션: 서명 확인 통과", () => assert.equal(verifySessionToken(createSessionToken({ uid: "u1", exp: now + 60 }, S), S, now)?.uid, "u1"));
t("세션: 다른 비밀값 거부", () => assert.equal(verifySessionToken(createSessionToken({ uid: "u1", exp: now + 60 }, S), S + "x", now), null));
t("세션: 만료 거부", () => assert.equal(verifySessionToken(createSessionToken({ uid: "u1", exp: now - 1 }, S), S, now), null));
t("세션: 내용 바꿔치기 거부", () => {
  const [, sig] = createSessionToken({ uid: "u1", exp: now + 60 }, S).split(".");
  const forged = Buffer.from(JSON.stringify({ uid: "admin", exp: now + 60 })).toString("base64url");
  assert.equal(verifySessionToken(`${forged}.${sig}`, S, now), null);
});
t("세션: 빈 값·이상한 값 거부", () => ["", "abc", "a.b.c", "x".repeat(2000)].forEach((v) => assert.equal(verifySessionToken(v, S, now), null)));

const key = randomBytes(32);
t("암호화: 되돌리기", () => assert.equal(decrypt(key, encrypt(key, "토큰-값", "kakao:u1:access"), "kakao:u1:access"), "토큰-값"));
t("암호화: 암호문에 원문 없음", () => assert.ok(!encrypt(key, "secret-token-abc", "a").includes("secret-token-abc")));
t("암호화: 같은 값도 매번 다른 암호문", () => assert.notEqual(encrypt(key, "x", "a"), encrypt(key, "x", "a")));
t("암호화: 다른 사용자(aad)로는 복호화 실패", () => assert.throws(() => decrypt(key, encrypt(key, "x", "kakao:u1:access"), "kakao:u2:access")));
t("암호화: 다른 키로는 복호화 실패", () => assert.throws(() => decrypt(randomBytes(32), encrypt(key, "x", "a"), "a")));
t("암호화: 변조 감지", () => {
  const p = encrypt(key, "hello", "a").split(".");
  p[3] = Buffer.from("HELLO").toString("base64url");
  assert.throws(() => decrypt(key, p.join("."), "a"));
});
t("암호화: 32바이트 아닌 키 거부", () => assert.throws(() => encrypt(randomBytes(16), "x", "a")));

t("문구: [사이:다] 제목 포함", () => assert.ok(buildText("테스트", "본문").startsWith("[사이:다] 테스트\n")));
t("문구: 200자 넘으면 자름", () => {
  const s = buildText("제목", "가".repeat(500));
  assert.equal(s.length, TEXT_TEMPLATE_MAX);
  assert.ok(s.endsWith("…"));
});

// Asia/Seoul 기준 시각을 만든다(UTC+9)
const kst = (h: number) => new Date(Date.UTC(2026, 10, 28, (h - 9 + 24) % 24, 30));
t("금지 시간: 설정 없음", () => assert.equal(inQuietHours(null, null, kst(3)), false));
t("금지 시간: 23~9시 구간 안(23·0·8시)", () => [23, 0, 8].forEach((h) => assert.equal(inQuietHours(23, 9, kst(h)), true, `${h}시`)));
t("금지 시간: 23~9시 구간 밖(9·12·22시)", () => [9, 12, 22].forEach((h) => assert.equal(inQuietHours(23, 9, kst(h)), false, `${h}시`)));
t("금지 시간: 같은 날 구간 13~15시", () => {
  assert.equal(inQuietHours(13, 15, kst(14)), true);
  assert.equal(inQuietHours(13, 15, kst(15)), false);
});

let pass = 0;
for (const [name, fn] of tests) {
  try {
    fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    console.log(`FAIL  ${name}: ${(e as Error).message}`);
  }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

// lib/env-schema.ts 단위 테스트(가짜 값만 사용). 사용법: npm run test:env
import assert from "node:assert/strict";
import { envProblems } from "../lib/env-schema.ts";

const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64");
const base = {
  KAKAO_REST_API_KEY: "0123456789abcdef0123456789abcdef",
  KAKAO_CLIENT_SECRET: "fake-client-secret-0000",
  KAKAO_REDIRECT_URI: "http://localhost:3000/api/auth/kakao/callback",
  DATABASE_URL: "postgresql://user:pw@ep-fake.neon.tech/neondb?sslmode=require",
  AI_PROVIDER: "openrouter",
  AI_MODEL: "fake/model",
  OPENROUTER_API_KEY: "sk-or-fake",
  SESSION_SECRET: Buffer.alloc(32, 1).toString("base64url"),
  TOKEN_ENCRYPTION_KEY: b64(32),
  CRON_SECRET: "fake_cron_secret_0000",
  DEDUPE_HMAC_KEY: "fake_dedupe_key_000000000000000000000000000000",
  APP_BASE_URL: "http://localhost:3000",
};
const cases: [string, Record<string, string | undefined>, string[]][] = [
  ["전부 정상(openrouter, OPENAI_API_KEY 없음)", base, []],
  ["openrouter인데 OPENAI_API_KEY 빈 값", { ...base, OPENAI_API_KEY: "" }, []],
  ["openai로 바꾸면 OPENAI_API_KEY 필수", { ...base, AI_PROVIDER: "openai" }, ["OPENAI_API_KEY"]],
  ["openrouter 키 없음", { ...base, OPENROUTER_API_KEY: undefined }, ["OPENROUTER_API_KEY"]],
  ["알 수 없는 제공자", { ...base, AI_PROVIDER: "gemini" }, ["AI_PROVIDER"]],
  ["암호화 키 31바이트", { ...base, TOKEN_ENCRYPTION_KEY: b64(31) }, ["TOKEN_ENCRYPTION_KEY"]],
  ["세션 비밀값 짧음", { ...base, SESSION_SECRET: "short" }, ["SESSION_SECRET"]],
  ["리다이렉트 포트 3001", { ...base, KAKAO_REDIRECT_URI: "http://localhost:3001/api/auth/kakao/callback", APP_BASE_URL: "http://localhost:3001" }, ["KAKAO_REDIRECT_URI"]],
  ["리다이렉트 끝 슬래시", { ...base, KAKAO_REDIRECT_URI: "http://localhost:3000/api/auth/kakao/callback/" }, ["KAKAO_REDIRECT_URI"]],
  ["리다이렉트와 APP_BASE_URL 주소 다름", { ...base, APP_BASE_URL: "https://saida.vercel.app" }, ["KAKAO_REDIRECT_URI"]],
  ["배포 주소 http", { ...base, APP_BASE_URL: "http://saida.example.com", KAKAO_REDIRECT_URI: "http://saida.example.com/api/auth/kakao/callback" }, ["APP_BASE_URL"]],
  ["DB sslmode 없음", { ...base, DATABASE_URL: "postgresql://user:pw@ep-fake.neon.tech/neondb" }, ["DATABASE_URL"]],
  ["CRON 비밀값 없음", { ...base, CRON_SECRET: undefined }, ["CRON_SECRET"]],
  ["중복 키 비밀값 짧음", { ...base, DEDUPE_HMAC_KEY: "short" }, ["DEDUPE_HMAC_KEY"]],
];
let pass = 0;
for (const [name, env, expected] of cases) {
  try {
    assert.deepEqual(envProblems(env).sort(), [...expected].sort());
    pass++;
    console.log(`PASS  ${name}`);
  } catch {
    console.log(`FAIL  ${name}: ${envProblems(env).join(", ") || "(문제 없음)"}`);
  }
}
console.log(`\n${pass}/${cases.length} 통과`);
process.exit(pass === cases.length ? 0 : 1);

// API 점검(6단계 기준): 응답 형식 {status, data, message}, 세션 쿠키 로그인 확인, 팀 구성원 확인(DB), 입력 검증, 카카오 로그인 흐름.
// 사용법: npm run dev 를 켠 뒤 `npm run check:api`
// - .env.local의 SESSION_SECRET으로 테스트 세션 쿠키를 만들고, DATABASE_URL로 테스트용 사용자 2명·팀 1개를 만든 뒤
//   끝나면 그 ID로만 지운다(kakao_id는 음수로 실제 카카오 계정과 겹치지 않음). 값은 출력하지 않는다.
// - PROD=1 BASE_URL=… 이면 프로덕션 서버용 일부 점검만 한다.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const SECRET = env.SESSION_SECRET!;
const sql = neon(env.DATABASE_URL!);

const cookieFor = (uid: string, secret = SECRET, expSec = Math.floor(Date.now() / 1000) + 3600) =>
  `saida_session=${createSessionToken({ uid, exp: expSec }, secret)}`;

type R = { name: string; pass: boolean; detail: string };
const results: R[] = [];

async function call(name: string, method: string, path: string, opts: { cookie?: string; headers?: Record<string, string>; body?: unknown; raw?: string; form?: FormData } = {}, expect: number) {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.cookie) headers.cookie = opts.cookie;
  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
  }
  if (opts.raw !== undefined) body = opts.raw;
  if (opts.form) body = opts.form;
  try {
    const res = await fetch(BASE + path, { method, headers, body, redirect: "manual" });
    const data = (await res.json()) as { status: string; data: unknown; message: string };
    const keys = Object.keys(data).sort().join(",");
    const shapeOk = keys === "data,message,status" && (data.status === "ok" || data.status === "error");
    const pass = shapeOk && (res.status < 400) === (data.status === "ok") && res.status === expect;
    results.push({ name, pass, detail: `${method} ${path} → ${res.status} ${data.status} "${data.message.slice(0, 46)}"${pass ? "" : ` (기대 ${expect}${shapeOk ? "" : `, 형식 ${keys}`})`}` });
    return { res, data };
  } catch (e) {
    results.push({ name, pass: false, detail: `요청 실패 ${(e as Error).message}` });
    return null;
  }
}

async function redirectCheck(name: string, path: string, cookie: string | undefined, check: (loc: URL, res: Response) => boolean) {
  const res = await fetch(BASE + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
  const loc = res.headers.get("location");
  const pass = res.status === 302 && !!loc && check(new URL(loc, BASE), res);
  const shown = loc ? new URL(loc, BASE) : null;
  // 위치는 경로·검사에 필요한 쿼리 이름만 보여 준다(키 값 등은 출력하지 않음)
  results.push({ name, pass, detail: `GET ${path.split("?")[0]} → ${res.status} ${shown ? `${shown.origin}${shown.pathname}${shown.searchParams.has("login") ? `?login=${shown.searchParams.get("login")}` : ""}` : "(Location 없음)"}` });
  return res;
}

const fileForm = (name: string, content: string) => {
  const f = new FormData();
  f.append("file", new Blob([content], { type: "text/plain" }), name);
  return f;
};

if (process.env.PROD === "1") {
  await call("[prod] 개발용 헤더로 로그인 불가", "GET", "/api/me", { headers: { "x-saida-dev-user": randomUUID() } }, 401);
} else {
  // 테스트용 데이터
  const [a] = await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, '테스트-구성원') RETURNING id`;
  const [b] = await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, '테스트-외부인') RETURNING id`;
  const [t] = await sql`INSERT INTO teams (name, created_by) VALUES ('테스트 팀(check-api)', ${a.id}) RETURNING id`;
  await sql`INSERT INTO team_members (team_id, user_id, role) VALUES (${t.id}, ${a.id}, 'leader')`;
  const ME = cookieFor(a.id as string);
  const OUT = cookieFor(b.id as string);
  const T = t.id as string;
  const OTHER = randomUUID();

  try {
    // 카카오 로그인 시작
    const login = await redirectCheck("로그인 → 카카오 인가 페이지", "/api/auth/kakao/login", undefined, (u) =>
      u.origin === "https://kauth.kakao.com" && u.pathname === "/oauth/authorize" && u.searchParams.get("response_type") === "code" &&
      !!u.searchParams.get("state") && !!u.searchParams.get("client_id") && !!u.searchParams.get("redirect_uri") && !u.searchParams.has("client_secret") && !u.searchParams.has("scope"));
    const stateCookie = login.headers.get("set-cookie") ?? "";
    results.push({ name: "state 쿠키 httpOnly", pass: /saida_oauth=/.test(stateCookie) && /HttpOnly/i.test(stateCookie), detail: "Set-Cookie 속성 확인" });
    await redirectCheck("추가 동의 scope=talk_message", "/api/auth/kakao/login?scope=talk_message&next=/settings", undefined, (u) => u.searchParams.get("scope") === "talk_message");
    await call("허용 안 된 scope", "GET", "/api/auth/kakao/login?scope=friends", {}, 400);
    await call("외부로 돌아가기 거부", "GET", "/api/auth/kakao/login?next=//evil.example", {}, 400);

    // 콜백
    const st = new URL(login.headers.get("location")!).searchParams.get("state")!;
    const oauthCookie = stateCookie.split(";")[0];
    await redirectCheck("콜백 state 쿠키 없음", `/api/auth/kakao/callback?code=x&state=${st}`, undefined, (u) => u.searchParams.get("login") === "state");
    await redirectCheck("콜백 state 불일치", `/api/auth/kakao/callback?code=x&state=wrong`, oauthCookie, (u) => u.searchParams.get("login") === "state");
    await redirectCheck("콜백 사용자 취소", `/api/auth/kakao/callback?error=access_denied&state=${st}`, oauthCookie, (u) => u.searchParams.get("login") === "cancelled");
    const badCode = await redirectCheck("콜백 가짜 인가 코드(카카오가 거부)", `/api/auth/kakao/callback?code=fake-code&state=${st}`, oauthCookie, (u) => u.searchParams.get("login") === "failed");
    results.push({ name: "로그인 실패 시 세션 쿠키 없음", pass: !/saida_session=[^;]/.test(badCode.headers.get("set-cookie") ?? ""), detail: "Set-Cookie 확인" });

    // 세션
    await call("내 정보 비로그인", "GET", "/api/me", {}, 401);
    await call("개발용 헤더는 더 이상 안 됨", "GET", "/api/me", { headers: { "x-saida-dev-user": a.id as string } }, 401);
    await call("다른 비밀값으로 서명한 쿠키", "GET", "/api/me", { cookie: cookieFor(a.id as string, "wrong-secret-wrong-secret-wrong-secret") }, 401);
    await call("만료된 쿠키", "GET", "/api/me", { cookie: cookieFor(a.id as string, SECRET, Math.floor(Date.now() / 1000) - 10) }, 401);
    await call("없는 사용자의 쿠키", "GET", "/api/me", { cookie: cookieFor(randomUUID()) }, 401);
    const meRes = await call("내 정보", "GET", "/api/me", { cookie: ME }, 200);
    const meData = meRes?.data.data as { nickname?: string; kakao?: { connected: boolean } } | undefined;
    results.push({ name: "내 정보에 토큰 값 없음", pass: !!meData && meData.kakao?.connected === false && !JSON.stringify(meData).match(/token_enc|access_token"|refresh_token"/), detail: "응답 필드 확인" });
    await call("로그아웃", "POST", "/api/auth/logout", { cookie: ME }, 200);
    await call("다른 사이트에서 온 POST 거부", "POST", "/api/settings/notify", { cookie: ME, headers: { origin: "https://evil.example" }, body: { kakaoEnabled: false } }, 403);

    // 알림 설정·테스트 메시지(카카오 토큰 없는 테스트 사용자)
    await call("알림 설정 토큰 없음", "POST", "/api/settings/notify", { cookie: ME, body: { kakaoEnabled: true } }, 409);
    await call("알림 설정 검증 오류", "POST", "/api/settings/notify", { cookie: ME, body: { quietHours: { from: 25, to: 9 } } }, 400);
    const tm = await call("테스트 메시지(토큰 없음 → 건너뜀)", "POST", "/api/kakao/test-message", { cookie: ME }, 200);
    const tmd = tm?.data.data as { status?: string; reason?: string } | undefined;
    results.push({ name: "건너뜀 이유 no_token", pass: tmd?.status === "skipped" && tmd.reason === "no_token", detail: `${tmd?.status}/${tmd?.reason}` });
    const [logRow] = await sql`SELECT result, error_code FROM notification_log WHERE user_id = ${a.id} ORDER BY id DESC LIMIT 1`;
    results.push({ name: "notification_log 기록", pass: logRow?.result === "skipped" && logRow?.error_code === "no_token", detail: `${logRow?.result}/${logRow?.error_code}` });
    await call("테스트 메시지 비로그인", "POST", "/api/kakao/test-message", {}, 401);

    // 팀(DB 구성원 확인)
    await call("팀 ID 형식(UUID 아님)", "GET", "/api/teams/T-demo/tasks", { cookie: ME }, 400);
    await call("업무 목록(구성원)", "GET", `/api/teams/${T}/tasks`, { cookie: ME }, 200);
    await call("업무 목록 외부인", "GET", `/api/teams/${T}/tasks`, { cookie: OUT }, 403);
    await call("업무 목록 없는 팀", "GET", `/api/teams/${OTHER}/tasks`, { cookie: ME }, 403);
    await call("업무 목록 비로그인", "GET", `/api/teams/${T}/tasks`, {}, 401);
    await call("업무 변경(미구현)", "PATCH", `/api/teams/${T}/tasks`, { cookie: ME, body: { taskId: randomUUID(), changes: { due: null } } }, 501);
    await call("결정 목록", "GET", `/api/teams/${T}/decisions`, { cookie: ME }, 200);
    await call("팀 공지", "GET", `/api/teams/${T}/notices`, { cookie: ME }, 200);
    await call("팀 공지 외부인", "GET", `/api/teams/${T}/notices`, { cookie: OUT }, 403);
    await call("초대 링크(13+ 개선에서 구현, 자세한 점검은 check:account)", "POST", `/api/teams/${T}/invite`, { cookie: ME }, 200);
    await call("동의 저장", "POST", `/api/teams/${T}/consent`, { cookie: ME, body: { consent: true } }, 200);
    await call("업로드 외부인", "POST", `/api/teams/${T}/uploads`, { cookie: OUT, form: fileForm("a.txt", "x") }, 403);
    await call("업로드 PDF", "POST", `/api/teams/${T}/uploads`, { cookie: ME, form: fileForm("a.pdf", "x") }, 415);
    await call("업로드 확인 안 된 형식", "POST", `/api/teams/${T}/uploads`, { cookie: ME, form: fileForm("chat.csv", "대화") }, 422); // TXT·MD는 회의록·문서로 읽음(리디자인 v2)
    await call("팀 만들기 검증 오류", "POST", "/api/teams", { cookie: ME, body: { name: "", startDate: "2026-11-01", endDate: "2026-12-01" } }, 400);
    await call("깨진 JSON", "POST", "/api/teams", { cookie: ME, body: "{name:" }, 400);
    await call("JSON 아님", "POST", "/api/teams", { cookie: ME, raw: "name=x" }, 415);
    await call("편지 초안 외부 팀", "POST", "/api/letters/draft", { cookie: ME, body: { teamId: OTHER, text: "안녕", recipient: { type: "team" } } }, 403);
    await call("편지 초안 나에게", "POST", "/api/letters/draft", { cookie: ME, body: { teamId: T, text: "안녕", recipient: { type: "member", memberId: a.id } } }, 400);
    await call("편지 승인 없이 보내기", "POST", `/api/letters/${randomUUID()}/send`, { cookie: ME, body: {} }, 400);
    await call("받은 편지", "GET", "/api/letters/inbox", { cookie: ME }, 200);
    await call("내 참여 요청", "GET", "/api/nudges", { cookie: ME }, 200);
    await call("에이전트 외부 팀", "POST", "/api/agent/chat", { cookie: ME, body: { teamId: OTHER, message: "할 일?" } }, 403);
    await call("업로드 조회 없음", "GET", `/api/uploads/${randomUUID()}`, { cookie: ME }, 404);

    // 예약 작업
    const cron = env.CRON_SECRET;
    await call("Cron 인증 없음", "GET", "/api/cron/reminders", {}, 401);
    await call("Cron 틀린 값", "GET", "/api/cron/reminders", { headers: { authorization: "Bearer wrong" } }, 401);
    if (cron) await call("Cron 맞는 값", "GET", "/api/cron/reminders", { headers: { authorization: `Bearer ${cron}` } }, 200);
  } finally {
    // 이 스크립트가 만든 행만 ID로 지운다(팀 → 구성원 연쇄 삭제, 사용자 → 알림 기록 연쇄 삭제)
    await sql`DELETE FROM teams WHERE id = ${T}`;
    await sql`DELETE FROM users WHERE id = ANY(${[a.id, b.id]}) AND kakao_id < 0`;
    const [left] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[a.id, b.id]})`;
    results.push({ name: "테스트 데이터 정리", pass: left.n === 0, detail: `남은 테스트 사용자 ${left.n}` });
  }
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name.padEnd(24)} ${r.detail}`);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);

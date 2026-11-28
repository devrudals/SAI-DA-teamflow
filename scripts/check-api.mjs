// 3단계 API 뼈대 점검: 응답 형식 {status, data, message}, 인증·팀 구성원 확인, 입력 검증.
// 사용법: 개발 서버(npm run dev)를 켠 뒤 `npm run check:api` (BASE_URL로 주소 변경 가능)
// 프로덕션 모드 점검: `PROD=1 npm run check:api` → 개발용 임시 사용자 헤더가 무시되는지 본다.
// CRON_SECRET 점검: 서버와 같은 값을 CRON_SECRET 환경변수로 넘기면 인증 성공까지 본다(값은 출력하지 않음).

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PROD = process.env.PROD === "1";
const ME = { "x-saida-dev-user": "m1" }; // 개발용 임시 사용자(팀 T-demo 구성원)
const OUTSIDER = { "x-saida-dev-user": "u-outsider" };
const T = "T-demo";

const results = [];

async function call(name, method, path, { headers = {}, body, form, raw } = {}, expect) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  if (raw) Object.assign(init, raw);
  if (form) init.body = form;
  let res, data;
  try {
    res = await fetch(BASE + path, init);
    data = await res.json();
  } catch (e) {
    results.push({ name, pass: false, detail: `요청 실패 ${e.message}` });
    return;
  }
  const keys = Object.keys(data).sort().join(",");
  const shapeOk = keys === "data,message,status" && (data.status === "ok" || data.status === "error") && typeof data.message === "string";
  const statusMatches = (res.status < 400) === (data.status === "ok");
  const pass = shapeOk && statusMatches && res.status === expect;
  results.push({ name, pass, detail: `${method} ${path} → ${res.status} ${data.status} "${data.message.slice(0, 50)}"${pass ? "" : ` (기대 ${expect}, 형식 ${shapeOk ? "OK" : keys})`}` });
  return data;
}

const fileForm = (name, content) => {
  const f = new FormData();
  f.append("file", new Blob([content], { type: "text/plain" }), name);
  return f;
};

if (PROD) {
  // 프로덕션 빌드에서는 개발용 헤더가 무시되어야 한다.
  await call("[prod] 개발용 헤더 무시 /api/me", "GET", "/api/me", { headers: ME }, 401);
  await call("[prod] 개발용 헤더 무시 tasks", "GET", `/api/teams/${T}/tasks`, { headers: ME }, 401);
} else {
  // 인증
  await call("카카오 로그인(미구현)", "GET", "/api/auth/kakao/login", {}, 501);
  await call("콜백 code 없음", "GET", "/api/auth/kakao/callback", {}, 400);
  await call("콜백 동의 취소", "GET", "/api/auth/kakao/callback?error=access_denied", {}, 400);
  await call("콜백 code 있음(미구현)", "GET", "/api/auth/kakao/callback?code=abc&state=xyz", {}, 501);
  await call("로그아웃", "POST", "/api/auth/logout", {}, 200);
  await call("내 정보 비로그인", "GET", "/api/me", {}, 401);
  await call("내 정보", "GET", "/api/me", { headers: ME }, 200);
  await call("잘못된 개발용 헤더", "GET", "/api/me", { headers: { "x-saida-dev-user": "a b/c" } }, 401);

  // 팀
  await call("팀 만들기 비로그인", "POST", "/api/teams", { body: { name: "x", startDate: "2026-11-01", endDate: "2026-12-01" } }, 401);
  await call("팀 만들기 JSON 아님", "POST", "/api/teams", { headers: ME, raw: { body: "name=x" } }, 415);
  await call("팀 만들기 깨진 JSON", "POST", "/api/teams", { headers: ME, body: "{name:" }, 400);
  await call("팀 만들기 기간 역전", "POST", "/api/teams", { headers: ME, body: { name: "7조", startDate: "2026-12-10", endDate: "2026-12-01" } }, 400);
  await call("팀 만들기 날짜 형식", "POST", "/api/teams", { headers: ME, body: { name: "7조", startDate: "11/1", endDate: "2026-12-01" } }, 400);
  await call("팀 만들기(미구현)", "POST", "/api/teams", { headers: ME, body: { name: "7조", startDate: "2026-11-01", endDate: "2026-12-12" } }, 501);
  await call("초대 다른 팀", "POST", `/api/teams/T-other/invite`, { headers: ME }, 403);
  await call("초대 비구성원", "POST", `/api/teams/${T}/invite`, { headers: OUTSIDER }, 403);
  await call("초대(미구현)", "POST", `/api/teams/${T}/invite`, { headers: ME }, 501);
  await call("팀 ID 형식 오류", "POST", `/api/teams/${encodeURIComponent("../x")}/invite`, { headers: ME }, 400);
  await call("참여 코드 형식", "POST", `/api/teams/${T}/join`, { headers: OUTSIDER, body: { inviteCode: "x" } }, 400);
  await call("참여(미구현)", "POST", `/api/teams/${T}/join`, { headers: OUTSIDER, body: { inviteCode: "abcdef12" } }, 501);
  await call("동의 값 오류", "POST", `/api/teams/${T}/consent`, { headers: ME, body: { consent: "yes" } }, 400);
  await call("동의 비구성원", "POST", `/api/teams/${T}/consent`, { headers: OUTSIDER, body: { consent: true } }, 403);
  await call("동의(미구현)", "POST", `/api/teams/${T}/consent`, { headers: ME, body: { consent: true } }, 501);

  // 업로드·분석
  await call("업로드 비구성원", "POST", `/api/teams/${T}/uploads`, { headers: OUTSIDER, form: fileForm("a.txt", "x") }, 403);
  await call("업로드 JSON으로 보냄", "POST", `/api/teams/${T}/uploads`, { headers: ME, body: {} }, 415);
  await call("업로드 파일 없음", "POST", `/api/teams/${T}/uploads`, { headers: ME, form: new FormData() }, 400);
  await call("업로드 PDF", "POST", `/api/teams/${T}/uploads`, { headers: ME, form: fileForm("a.pdf", "x") }, 415);
  await call("업로드 빈 파일", "POST", `/api/teams/${T}/uploads`, { headers: ME, form: fileForm("a.txt", "") }, 400);
  await call("업로드 큰 파일", "POST", `/api/teams/${T}/uploads`, { headers: ME, form: fileForm("a.txt", "가".repeat(1.5 * 1024 * 1024)) }, 413);
  await call("업로드(미구현)", "POST", `/api/teams/${T}/uploads`, { headers: ME, form: fileForm("chat.txt", "2026년 11월 28일\n하늘 : 안녕") }, 501);
  await call("업로드 조회 없음", "GET", "/api/uploads/U-1", { headers: ME }, 404);
  await call("업로드 조회 비로그인", "GET", "/api/uploads/U-1", {}, 401);
  await call("매핑 빈 목록", "POST", "/api/uploads/U-1/mapping", { headers: ME, body: { mappings: [] } }, 400);
  await call("매핑 없음", "POST", "/api/uploads/U-1/mapping", { headers: ME, body: { mappings: [{ chatName: "하늘", memberId: null }] } }, 404);
  await call("분석 없음", "POST", "/api/uploads/U-1/analyze", { headers: ME }, 404);
  await call("후보 결정 값 오류", "POST", "/api/extractions/X-1/decide", { headers: ME, body: { decision: "maybe" } }, 400);
  await call("후보 수정인데 내용 없음", "POST", "/api/extractions/X-1/decide", { headers: ME, body: { decision: "edit" } }, 400);
  await call("후보 결정 없음", "POST", "/api/extractions/X-1/decide", { headers: ME, body: { decision: "approve" } }, 404);

  // 업무·결정
  await call("업무 목록", "GET", `/api/teams/${T}/tasks`, { headers: ME }, 200);
  await call("업무 목록 상태값 오류", "GET", `/api/teams/${T}/tasks?status=late`, { headers: ME }, 400);
  await call("업무 목록 다른 팀", "GET", `/api/teams/T-other/tasks`, { headers: ME }, 403);
  await call("업무 목록 비로그인", "GET", `/api/teams/${T}/tasks`, {}, 401);
  await call("업무 변경 항목 없음", "PATCH", `/api/teams/${T}/tasks`, { headers: ME, body: { taskId: "TK-1", changes: {} } }, 400);
  await call("업무 변경(미구현)", "PATCH", `/api/teams/${T}/tasks`, { headers: ME, body: { taskId: "TK-1", changes: { due: null } } }, 501);
  await call("결정 목록", "GET", `/api/teams/${T}/decisions?kind=undecided`, { headers: ME }, 200);
  await call("결정 목록 날짜 오류", "GET", `/api/teams/${T}/decisions?from=어제`, { headers: ME }, 400);
  await call("제안 결정 값 오류", "POST", "/api/proposals/P-1/decide", { headers: ME, body: { decision: "edit" } }, 400);
  await call("제안 없음", "POST", "/api/proposals/P-1/decide", { headers: ME, body: { decision: "reject" } }, 404);

  // 편지
  await call("편지 받는 사람 없음", "POST", "/api/letters/draft", { headers: ME, body: { teamId: T, text: "마감 지켜 주세요" } }, 400);
  await call("편지 너무 김", "POST", "/api/letters/draft", { headers: ME, body: { teamId: T, text: "가".repeat(1001), recipient: { type: "team" } } }, 400);
  await call("편지 나에게", "POST", "/api/letters/draft", { headers: ME, body: { teamId: T, text: "안녕", recipient: { type: "member", memberId: "m1" } } }, 400);
  await call("편지 다른 팀", "POST", "/api/letters/draft", { headers: ME, body: { teamId: "T-other", text: "안녕", recipient: { type: "team" } } }, 403);
  await call("편지 초안(미구현)", "POST", "/api/letters/draft", { headers: ME, body: { teamId: T, text: "마감 지켜 주세요", recipient: { type: "member", memberId: "m4" } } }, 501);
  await call("편지 승인 없이 보내기", "POST", "/api/letters/L-1/send", { headers: ME, body: {} }, 400);
  await call("편지 confirm:false", "POST", "/api/letters/L-1/send", { headers: ME, body: { confirm: false } }, 400);
  await call("편지 보내기 없음", "POST", "/api/letters/L-1/send", { headers: ME, body: { confirm: true } }, 404);
  await call("받은 편지", "GET", "/api/letters/inbox", { headers: ME }, 200);
  await call("받은 편지 다른 팀", "GET", "/api/letters/inbox?teamId=T-other", { headers: ME }, 403);
  await call("보낸 편지", "GET", `/api/letters/sent?teamId=${T}`, { headers: ME }, 200);
  await call("보낸 편지 비로그인", "GET", "/api/letters/sent", {}, 401);

  // 알림
  await call("팀 공지", "GET", `/api/teams/${T}/notices`, { headers: ME }, 200);
  await call("팀 공지 비구성원", "GET", `/api/teams/${T}/notices`, { headers: OUTSIDER }, 403);
  await call("내 참여 요청", "GET", "/api/nudges", { headers: ME }, 200);
  await call("내 참여 요청 비로그인", "GET", "/api/nudges", {}, 401);
  await call("알림 설정 빈 값", "POST", "/api/settings/notify", { headers: ME, body: {} }, 400);
  await call("알림 설정 시각 오류", "POST", "/api/settings/notify", { headers: ME, body: { quietHours: { from: 25, to: 9 } } }, 400);
  await call("알림 설정(미구현)", "POST", "/api/settings/notify", { headers: ME, body: { kakaoEnabled: false } }, 501);

  // 에이전트
  await call("에이전트 빈 메시지", "POST", "/api/agent/chat", { headers: ME, body: { teamId: T, message: "  " } }, 400);
  await call("에이전트 다른 팀", "POST", "/api/agent/chat", { headers: ME, body: { teamId: "T-other", message: "할 일?" } }, 403);
  await call("에이전트(미구현)", "POST", "/api/agent/chat", { headers: ME, body: { teamId: T, message: "이번 주 할 일?" } }, 501);

  // 예약 작업
  const cron = process.env.CRON_SECRET;
  if (cron) {
    await call("Cron 인증 없음", "GET", "/api/cron/reminders", {}, 401);
    await call("Cron 틀린 값", "GET", "/api/cron/reminders", { headers: { authorization: "Bearer wrong" } }, 401);
    await call("Cron 맞는 값", "GET", "/api/cron/reminders", { headers: { authorization: `Bearer ${cron}` } }, 200);
  } else {
    await call("Cron (CRON_SECRET 미설정 서버)", "GET", "/api/cron/reminders", {}, 503);
  }

  // 없는 경로
  const r = await fetch(BASE + "/api/nope");
  results.push({ name: "없는 API 경로", pass: r.status === 404, detail: `GET /api/nope → ${r.status}` });
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name.padEnd(22)} ${r.detail}`);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);

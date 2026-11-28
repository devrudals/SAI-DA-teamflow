# 사이:다(SAI:DA) 진행 기록

> 기준: `docs/SAIDA_사이다_프롬프트_단계별.md` + `웹앱_바이브코딩_종합템플릿.md`(2026-11-28판). 두 md 파일은 수정하지 않습니다.
> 모든 단계에 [공통 원칙]·[사이:다 원칙]을 적용합니다. 보류 사항과 `{중괄호}` 값은 사용자에게 확인한 뒤 정합니다.

## 단계 현황

| 단계 | 상태 | 날짜 |
|---|---|---|
| 0 | 요약·확인 완료 | 2026-11-28 |
| 1 | 완료·확인됨 | 2026-11-28 |
| 2 | 완료·확인됨 | 2026-11-28 |
| 2+ | 브랜드 디자인 교체 완료·확인됨 | 2026-11-28 |
| 3 | 완료 보고, 사용자 확인 대기 | 2026-11-28 |

## 결정 사항

- (1단계) Next.js 16.4.6(App Router, Turbopack) + React 19.3 + TypeScript 5.9 + ESLint 9. Tailwind는 쓰지 않음(프롬프트의 "반응형 CSS"를 따름).
- (1단계) 추가 패키지: `zod`, `@neondatabase/serverless`, `openai`(OpenAI 호환 SDK, OpenRouter는 baseURL로 전환), `server-only`.
- (1단계) 폴더 이름에 대문자가 있어 npm 패키지명 규칙에 맞지 않으므로, 스크래치 폴더에서 생성한 뒤 옮기고 패키지명은 `sai-da`로 정함.
- (1단계) `create-next-app` 기본값으로 `next.config.ts`에 `cacheComponents`, `partialPrefetching`이 켜져 있음. 그대로 두었고 이후 단계에서 문제가 되면 다시 검토.
- (1단계) DB 연결은 5단계 프롬프트대로 `lib/db.ts` 파일로 만들 예정(`lib/db/` 폴더는 만들지 않음).
- (1단계) 기본 화면은 자리표시용. 디자인 `{분위기·색·글꼴}`은 2단계 시작 때 확인하기로 함. 기본 Geist 글꼴(라틴 전용)은 빼고 시스템 한글 글꼴을 씀.
- (1단계) `.gitignore`: `.env*`는 무시하되 `!.env.example`은 예외, `/data/private/*`는 무시(`.gitkeep`만 추적).

- (2단계) 디자인: 처음엔 "신뢰가는 푸른 계열"(#2456d6)이었으나 2단계+에서 새 브랜드 팔레트로 교체(아래). 라이트 모드만. 모바일 우선(하단 탭), 860px 이상은 상단 메뉴.
- (2단계) 글꼴: 사용자 선호는 산돌 고고라운드였지만 이 Mac에 설치돼 있지 않고 웹 배포용 라이선스 필요 → 사용자 지시("없으면 pretendard")대로 Pretendard(OFL-1.1, npm `pretendard`, next/font/local로 자체 호스팅). 라이선스를 구하면 `app/layout.tsx`의 localFont만 바꾸면 됨.
- (2단계) 가상 데이터는 `lib/mock/`(인물·대화 모두 가상, 기준일 2026-11-28 고정). 모든 화면 상단에 "예시 데이터" 배너.
- (2단계) 상태 미리보기 패널(시연용): 정상/로딩/빈 화면/오류 + 분석 동의 미완료 + 카톡 알림 미동의. sessionStorage에 저장.
- (2단계) 순화 결과는 사람이 미리 쓴 예시 6개(9단계 샘플 5개 + 보류 정책 시연 1개)만 있음. 그 밖의 문장은 원문을 그대로 보여 주고 안내함(지어내지 않음).
- (2단계) 심각한 내용: 프롬프트에 적힌 기본 동작(안내 + 그래도 다듬기/보내지 않기)만 화면에 넣음. 추가 안내 문구는 정책 보류라 넣지 않음.
- (2단계) 알림 금지 시간 기본값은 "설정 안 함"으로 둠. {23}~{9}시는 10단계에서 확인.
- (2단계) 참고: Next 16 `cacheComponents`가 이전 페이지를 숨긴 채 DOM에 유지함(상태 보존). 테스트 스크립트에서 보이는 요소만 골라야 함.

- (2단계+) 색: `img/Color Palette.png` 기준 원색 토큰 6개(`--soda-lime`, `--fresh-green`, `--deep-green`, `--sparkling-mint`, `--soda-white`, `--deep-ink`)와 의미 토큰(`--bg`, `--surface`, `--primary` …)을 `app/globals.css` :root에 둠.
  - Soda Lime: 선택된 탭·메뉴, 배지(진행 중·팀장 등), D-day, 바뀐 표현 하이라이트. 글자 색으로 안 씀
  - Fresh Green: 완료·동의 배지, 유지한 요청 칩(채움, 글자는 Deep Ink), 근거 메시지 왼쪽 줄, 진행 단계 막대. 밝은 배경 위 글자로 안 씀
  - Deep Green: 주 버튼(글자 Soda White), 제목, 링크, 포커스 테두리, 내 챗 말풍선
  - Sparkling Mint: 카드 배경 / Soda White: 페이지 배경, 입력칸 / Deep Ink: 본문
  - 팔레트 밖 색(계산값): 보조 글자 #4B5E53(흰 6.9·민트 6.5·라임 5.3), 카드 안 구역 #E4F5D8, 장식 구분선 #D5E6CC·#A9CF96, 입력칸 테두리 #7D9686(3.2:1), 경고 #8A5300(흰 6.3·경고 배경 #FFF3D4 위 5.7), 오류 #B42318(흰 6.5·오류 배경 #FDEDEA 위 5.8). 카카오 버튼은 카카오 노란색 유지
  - "예시 데이터" 배너는 브랜드 색이 아닌 경고 색 유지(가상 데이터 주의 표시라서)
- (2단계+) 이미지: `img/` 원본은 그대로 두고 `public/brand/`에 WebP 생성(sharp, 캐릭터 512px q85, 배너 최대 1600px q88). 캐릭터 8종 14~42KB, 배너 lime 1600×693 40KB, deepgreen 1044×402 16KB(원본이 1600보다 작아 확대 안 함).
- (2단계+) 파비콘: saida-default를 여백 잘라 `app/favicon.ico`(16·32·48 PNG 담은 ICO, 기존 Next 기본 아이콘 교체), `app/icon.png` 256px, `app/apple-icon.png` 180px(Soda White 배경).
- (2단계+) 공유 미리보기: `app/opengraph-image.png` 1200×630 = banner-deepgreen을 배너 배경색(#0C5339) 캔버스 가운데에. WebP는 카카오 등 미리보기 지원이 고르지 않아 PNG로 만듦. 절대 주소는 `APP_BASE_URL`(없으면 localhost:3000) → 배포 때 설정 필요.
- (2단계+) 캐릭터 배치(한 화면에 하나, 상태 자리에만, 옆에 같은 뜻의 글 → alt="" ). 로그인의 배너는 로고 역할이라 alt="사이:다".
  - 로그인: banner-lime(상단) + hello("안녕하세요, 사이다예요!")
  - 내 화면: 사이다 챗 제목 옆 default ↔ 답 준비 중 thinking
  - 팀 대시보드: 팀 공지·리마인드 카드에 alert("마감이 다가온 업무가 N건")
  - 업로드: 업로드 완료 great → 분석 중 thinking(예시 0.7초 상태 추가) → 승인 후 great / 동의 미완료 worried
  - 편지 쓰기: 털어놓기·검토 talking, 심각한 내용 안내 worried, 보낸 뒤 great
  - 편지함: 받은 편지 default(사이다 발신 안내 1회), 받은 편지 없음 sleep, 의견 요청 alert
  - 설정: 알림 금지 시간 sleep / 카톡 미동의일 때는 worried(그때 sleep은 숨김)
  - 팀 만들기: 동의 미완료일 때 worried
  - 공통 상태: 로딩 thinking, 빈 화면 sleep, 오류 worried
- (2단계+) banner-deepgreen: 공유 미리보기 + 로그인 화면 아래 소개 영역(Deep Green 배경, 글자 Soda White 9.7:1, 로고는 위 라임 배너가 전하므로 alt="")에 씀. 사용자 요청.
- (2단계+) `img/` 원본 11개(8.7MB)는 백업용으로 커밋 대상에 둠(.gitignore에 넣지 않음). 사용자 결정.
- (규칙) 시작 프롬프트의 규칙 1~6과 두 md 경로를 `CLAUDE.md`에 정리(새 대화에서 자동 적용). `@AGENTS.md`(Next.js 문서 안내)도 불러옴.
- (3단계) 응답 형식 `{status, data, message}`: status는 "ok" | "error", HTTP 코드는 응답 코드로 따로. 실패 시 data는 null, 입력 검증 실패만 `data.issues: [{path, message}]`. 메시지는 한국어(Zod 한국어 로케일 + 주요 필드는 직접 쓴 문구).
- (3단계) 아직 연결 안 된 실행 기능(POST·PATCH)은 검증을 통과해도 **501** + "N단계에서 구현 예정"으로 돌려줌(성공처럼 보이지 않게). 목록 조회(GET)는 200 + `{items: []}`. ID로 찾는 자원(업로드·후보·제안·편지)은 DB가 없어 404.
- (3단계) 개발용 임시 로그인: `next dev`(NODE_ENV=development)에서만 `x-saida-dev-user` 헤더로 사용자를 흉내 냄. 프로덕션 빌드에서는 무시됨(확인함). **6단계에서 세션 쿠키로 바꾸고 이 장치를 지움.**
- (3단계) 팀 구성원 확인 `requireTeamMember`/`requireTeamLeader`(lib/auth/team.ts): 지금은 개발용 팀 T-demo(m1~m5)만. 없는 팀과 비구성원 모두 403 같은 문구(팀 존재 여부를 알려 주지 않음). 5단계에서 team_members 조회로 교체. 팀 ID가 URL에 없는 자원은 5단계에서 자원의 팀을 조회한 뒤 확인(주석으로 표시).
- (3단계) ID 형식 임시 규칙 `[A-Za-z0-9_-]{1,64}`. 5단계에서 DB 키가 정해지면 좁힘.
- (3단계) 업로드 임시 상한 4MB(Vercel 함수 요청 본문 4.5MB 한도보다 작게). 7단계에서 크기·줄 수 상한 다시 정함. TXT·MD만, 빈 파일 거부.
- (3단계) 편지 보내기는 본문에 `confirm: true`가 있어야 통과(승인 없이는 검증 단계에서 막힘). 자기 자신에게 편지 금지. 익명 기본값 true.
- (3단계) Cron: `Authorization: Bearer <CRON_SECRET>`를 timingSafeEqual로 비교. CRON_SECRET이 없으면 503.
- (3단계) Next 16 Cache Components: 요청을 읽지 않는 GET은 빌드 때 정적으로 굳으므로 kakao/login에 `connection()`을 넣음. `handle()`에서 `unstable_rethrow`로 Next 내부 신호를 다시 던짐(처음엔 이를 잡아 빌드 중 500으로 바꾸던 문제를 발견해 고침).
- (3단계) 예상 못 한 오류는 오류 이름만 로그에 남기고 사용자에게는 일반 문구 500.

## 구조 (2단계 기준)

```
app/page.tsx              화면 1 로그인
app/(app)/teams/new       화면 2 팀 만들기·초대
app/(app)/home            화면 3 개인 메인 (+ components/SaidaChat)
app/(app)/team            화면 4 팀 대시보드
app/(app)/upload          화면 5 업로드·분석 확인
app/(app)/letters/new     화면 6 마음의 편지 쓰기
app/(app)/letters         화면 7 편지함
app/(app)/settings        화면 8 설정
components/               AppShell, StatePanel, ScreenState, Saida(캐릭터), ui
public/brand/             캐릭터·배너 WebP / app/favicon.ico·icon.png·apple-icon.png·opengraph-image.png
lib/mock/                 가상 데이터·타입 / lib/demo-state.tsx 상태 미리보기 / lib/format.ts 날짜
app/api/                  3단계 API 뼈대 (아래 목록)
lib/api/                  response.ts(응답 형식·handle), validate.ts(JSON·쿼리·경로 검증)
lib/auth/                 session.ts(로그인 확인, 개발용 임시 사용자), team.ts(팀 구성원 확인)
schemas/api.ts            API 입력 Zod 스키마
scripts/check-api.mjs     API 점검 스크립트 (npm run check:api)
lib/env.ts      서버 전용 환경변수 읽기 (server-only, 값 출력 안 함)
lib/ai/client.ts AI_PROVIDER(openai|openrouter)·AI_MODEL로 OpenAI 호환 클라이언트 생성 (아직 호출 안 함)
lib/kakao, lib/parser, lib/crypto, agents, tools, schemas, db, scripts, tests/fixtures, data/private(git 제외)
```

## 실행 명령

- `npm install` — 의존성 설치
- `npm run dev` — 개발 서버 (http://localhost:3000)
- `npm run lint` / `npm run typecheck` / `npm run build`
- `npm run check:api` — 개발 서버를 켠 뒤 API 점검(74개). `PROD=1 BASE_URL=… npm run check:api`는 프로덕션 서버에서 개발용 헤더가 무시되는지 확인. CRON_SECRET을 서버와 같은 값으로 넘기면 Cron 인증 성공까지 확인

## 단계별 보고

### 1단계. 프로젝트 생성

**성공한 테스트**
- `npm run dev`를 실행한 뒤 `GET /` 응답 200, 제목 "사이:다(SAI:DA)", `lang="ko"`, 슬로건 표시 확인(curl)
- `npm run lint` 오류 0, `npm run typecheck` 통과, `npm run build` 성공(`/` 정적 렌더)
- `.gitignore` 확인: `.env`, `.env.local`, `.env.production`, `data/private/*`, `node_modules`, `.next`는 무시되고 `.env.example`은 추적됨
- 커밋 후보 파일 전체에서 키 패턴(sk-…, sk-or-v1-…, postgres://…@) 없음. `.env.local`은 아직 없음

**확인하지 못한 항목**
- 브라우저에서 직접 본 화면(모바일 포함). curl로 HTML만 확인함
- AI 클라이언트 실제 호출(키가 없고, 호출은 이후 단계에서 붙임)

**참고**
- dev 서버를 켜면 홈 폴더(`/Users/dlrudals`)의 `package-lock.json`을 무시했다는 경고가 나옴. 레포 밖 파일이라 동작에는 영향이 없음.

### 2단계. 프론트엔드 (가상 데이터)

**성공한 테스트** (Chrome에서 스크립트로 클릭·입력 후 DOM 확인, 개발 서버)
- 8개 화면 모두 열림, 모든 화면 상단 "예시 데이터" 배너, 글꼴 Pretendard 적용, 새로고침 시 콘솔 오류 없음
- 로그인: 카카오 버튼 → "아직 연결되지 않았어요" 안내(이동 없음), "예시 데이터로 둘러보기" → /home
- 개인 메인: 내 업무 D-2·D-5, 계산한 마감 표시, 편지·의견 요청 카드, 챗 질문 → 근거 ID가 붙은 예시 답변
- 팀 대시보드: 카드 6개, "점수·순위" 문구 없음, "확인 필요" 탭 필터(2건), 결측은 "정보 없음"/"확인 필요"
- 팀 만들기: 팀장 0명이면 저장 막힘, 종료일 < 시작일 오류, 저장 안내, 동의 5/5 ↔ 미완료 시 4/5 + 경고
- 업로드: PDF 거부, 빈 파일 거부, 업로드 → 전체 312 / 새 184 / 중복 117 / 해석 실패 3, 미연결 이름 1개 그대로 유지, 후보 4건 모두 근거 메시지 연결, 승인·거절 반영(승인 1/4), 동의 미완료 시 분석 차단
- 편지: 예시 문장 순화 → 바뀐 부분 2건·유지한 요청 표시, 익명 기본 + 추정 가능 안내, 받는 사람·확인 체크 전 보내기 비활성, 보내기 완료 화면, 위험 예시 → 안내 + 그래도 다듬기/보내지 않기, 그 밖의 문장 → 원문 유지 안내
- 편지함: 보낸 편지 원문은 기본 숨김 → "원문 보기"로만 표시, 읽음 관련 표시 없음
- 설정: 알림 금지 시간 기본 "설정 안 함", 한쪽만 고르면 오류, 데이터 삭제는 확인 단어 입력 후에만 활성, 카톡 미동의 시 스위치 대신 추가 동의 버튼 + 홈 안내
- 로딩·빈 화면·오류 상태 전환과 "다시 시도" 복귀
- 데스크톱(1280px) 상단 메뉴 레이아웃, 500px 너비에서 가로 넘침 요소 없음
- `npm run lint`, `npm run typecheck`, `npm run build`(정적 페이지 9개) 통과
- 커밋 후보에 키·토큰·.env.local·실제 대화 파일 없음, `NEXT_PUBLIC_` 없음

**확인하지 못한 항목**
- 실제 휴대폰과 375px 이하 화면(Chrome 창이 500px보다 좁아지지 않음)
- 스크린리더로 읽어 보기, 색 대비 수치 측정(키보드 포커스 스타일은 넣었지만 직접 Tab 이동 테스트는 안 함)
- Safari·Firefox

### 2단계+. 브랜드 디자인 교체 (색·이미지)

**성공한 테스트** (Chrome, 개발 서버, 화면에 보이는 요소만 검사)
- 실제 렌더된 글자 대비 자동 검사(배경 겹침·투명도 반영): 로그인·내 화면·팀·업로드·편지함·편지 쓰기·설정·팀 만들기와 각 상태(챗 답 준비 중, 업로드 완료·분석 중·승인, 동의 미완료, 받은 편지·보낸 편지·의견 요청 탭, 털어놓기·검토·보냄·심각한 내용, 카톡 미동의, 로딩·빈 화면·오류) 전부 4.5:1 미만 0건, 최저 5.73:1
- 위 모든 화면·상태에서 보이는 캐릭터 0~1개, 캐릭터 alt는 모두 빈 값, 로그인 배너 alt "사이:다"
- 500px 너비 5개 화면 가로 넘침 없음, 1366px 데스크톱 상단 메뉴(선택 메뉴 Soda Lime)
- `/favicon.ico`·`/icon.png`·`/apple-icon.png`·`/opengraph-image.png`·`/brand/*.webp` 200 응답, og:image 1200×630·alt·theme-color(#104d39) 태그 출력
- `img/` 원본 11개 수정 시각·크기 그대로
- `npm run lint`, `npm run typecheck`, `npm run build` 통과
- 커밋 후보에 키·토큰·.env.local 없음

**확인하지 못한 항목**
- 실제 휴대폰·375px 이하 화면(Chrome 창이 500px보다 좁아지지 않음)
- 카카오톡·SNS에서 실제 공유 미리보기(배포 주소가 있어야 확인 가능)
- 브라우저 탭 파비콘을 눈으로 본 것(응답·태그만 확인)
- 비활성 버튼 대비(WCAG 예외라 검사에서 뺌)

### 3단계. 백엔드 뼈대

**API 목록** (모두 `{status, data, message}`)
| 경로 | 지금 동작 |
|---|---|
| GET /api/auth/kakao/login | 501 (6단계) |
| GET /api/auth/kakao/callback | code·error 검증 → 400 / 501 |
| POST /api/auth/logout | 200 |
| GET /api/me | 로그인 확인 → 200 (개발용 임시 사용자) |
| POST /api/teams | 로그인·검증 → 501 |
| POST /api/teams/[id]/invite · consent | 로그인·구성원·검증 → 501 |
| POST /api/teams/[id]/join | 로그인·초대 코드 검증 → 501 |
| POST /api/teams/[id]/uploads | 로그인·구성원·multipart·형식·빈 파일·크기 → 501 (7단계) |
| GET /api/uploads/[id], POST …/mapping, …/analyze | 로그인·검증 → 404 |
| POST /api/extractions/[id]/decide, /api/proposals/[id]/decide | 로그인·검증 → 404 |
| GET·PATCH /api/teams/[id]/tasks, GET …/decisions, GET …/notices | 로그인·구성원·검증 → 200 `{items: []}` / PATCH 501 |
| POST /api/letters/draft | 로그인·검증·구성원·자기 자신 금지 → 501 (9단계) |
| POST /api/letters/[id]/send | 로그인·`confirm: true` 검증 → 404 |
| GET /api/letters/inbox · sent | 로그인(·teamId 있으면 구성원) → 200 `{items: []}` |
| GET /api/nudges | 로그인 → 200 `{items: []}` (본인 것만) |
| POST /api/settings/notify | 로그인·검증 → 501 |
| POST /api/agent/chat | 로그인·검증·구성원 → 501 (11단계) |
| GET /api/cron/reminders | CRON_SECRET → 401 / 503 / 200 `{processed: 0, …}` |

**성공한 테스트**
- `npm run check:api` 74/74 통과(개발 서버, 일회용 CRON 테스트 값 사용 후 삭제): 모든 응답이 `{status, data, message}` 세 키만 가짐, HTTP 코드와 status 일치, 비로그인 401, 다른 팀·비구성원 403, JSON 아님 415, 깨진 JSON·검증 오류 400, 큰 파일 413, 빈 목록 200, 미구현 501, 없는 자원 404, 없는 경로 404
- 프로덕션 서버(`next start`)에서 개발용 헤더 무시 → 401 (2/2)
- 서버 로그에 CRON 테스트 값·스택 없음
- `npm run lint`, `npm run typecheck`, `npm run build` 통과, API 26개 모두 ƒ(요청 때 실행)
- 로그인 화면 소개 영역: 대비 최저 6.27:1, 캐릭터 1개, 배너 alt 확인
- 커밋 후보에 키·토큰·.env.local 없음, NEXT_PUBLIC_ 없음

**확인하지 못한 항목**
- 예상 못 한 오류 → 500 응답(일부러 일으킬 경로가 아직 없음)
- 실제 카카오·DB·AI 호출(이 단계 범위 밖)
- 소개 영역의 500px 이하 모바일 화면(이번엔 창이 데스크톱 너비로만 열림)

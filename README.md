This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## 사이:다 환경변수 주의

- 변수 이름과 설명은 `.env.example`에 있고, 실제 값은 `.env.local`에만 둡니다(커밋 금지).
- `TOKEN_ENCRYPTION_KEY`와 `DEDUPE_HMAC_KEY`는 **한 번 정하면 바꾸지 마세요.**
  - `TOKEN_ENCRYPTION_KEY`를 바꾸면 저장된 카카오 토큰과 편지 원문을 풀 수 없게 됩니다.
  - `DEDUPE_HMAC_KEY`는 대화 메시지 중복 키(원문의 HMAC)를 만드는 비밀값입니다. 바꾸면 이미 올린 메시지와 새로 올린 메시지의 키가 달라져 **중복 거르기가 깨지고 같은 대화가 두 번 들어갑니다.** 원문 자체는 저장하지 않으므로 키를 다시 계산할 수도 없습니다.


## 사이:다 배포 절차 (Vercel, 사용자가 직접)

배포·콘솔 설정은 사용자가 직접 합니다. 아래 순서대로 체크하세요. 값은 어디에도 붙여 넣어 공유하지 말고, Vercel 화면에만 입력합니다.

### 0. 배포 전에 (로컬)
- [ ] `npm run lint` · `npm run typecheck` · `npm run build` 통과
- [ ] `npm run check:env`가 모두 true (값은 출력되지 않음)
- [ ] `git status`가 깨끗하고 `.env.local`·`data/private/`가 커밋되지 않았는지 확인

### 1. Vercel에서 가져오기(Import)
- [ ] Vercel 대시보드 → **Add New… → Project** → GitHub의 `devrudals/SAI-DA-teamflow` **Import**
- [ ] Framework Preset은 **Next.js**(자동 인식), Root Directory는 저장소 맨 위, Build Command·Output은 기본값
- [ ] **Environment Variables**에 아래 14개를 넣는다(Production. Preview에도 쓰려면 같이 체크). `NEXT_PUBLIC_` 변수는 없다

| 이름 | 넣을 값 |
|---|---|
| `KAKAO_REST_API_KEY` | 카카오 REST API 키(로컬과 같음) |
| `KAKAO_CLIENT_SECRET` | 카카오 클라이언트 시크릿(로컬과 같음) |
| `KAKAO_REDIRECT_URI` | 예상 주소로 `https://<프로젝트 이름>.vercel.app/api/auth/kakao/callback`(실제 주소가 다르면 3단계에서 고침) |
| `DATABASE_URL` | Neon 연결 문자열(로컬과 같은 DB면 같은 값) |
| `AI_PROVIDER` · `AI_MODEL` | 로컬과 같음(지금 `openrouter` · `openrouter/free`) |
| `OPENROUTER_API_KEY` (또는 `OPENAI_API_KEY`) | 고른 제공자의 키만 |
| `EMBEDDING_MODEL` | (선택) 비우면 기본 모델 |
| `SESSION_SECRET` | 로컬과 **같게** 해도 되고 새로 만들어도 됨(새로 만들면 로그인만 다시 하면 됨) |
| `TOKEN_ENCRYPTION_KEY` | 로컬과 같은 DB를 쓰면 **반드시 로컬과 같은 값**(다르면 저장된 카톡 토큰·편지 원문을 못 읽음) |
| `CRON_SECRET` | 16자 이상 무작위(로컬 값 그대로 써도 됨). Vercel Cron이 이 값으로 `/api/cron/reminders`를 부름 |
| `DEDUPE_HMAC_KEY` | 로컬과 같은 DB를 쓰면 **반드시 로컬과 같은 값**(다르면 같은 대화가 두 번 들어감). 한 번 정하면 바꾸지 말 것 |
| `APP_BASE_URL` | 예상 주소 `https://<프로젝트 이름>.vercel.app`(끝 슬래시 없이, 실제 주소가 다르면 3단계에서 고침). 로그인 뒤 저장·발송 요청의 출처 확인에도 쓰여 틀리면 403 |

- [ ] **Deploy** → 첫 배포가 끝나면 배포 주소(`https://<프로젝트>.vercel.app`)를 적어 둔다

### 2. 카카오 콘솔(Kakao Developers)
- [ ] [카카오 로그인] > [리다이렉트 URI]에 `https://<배포 주소>/api/auth/kakao/callback` **추가**(localhost 주소는 남겨 둠)
- [ ] [제품 링크 관리] > **[웹 도메인]**에 `https://<배포 주소>` 등록(「나에게 보내기」 메시지 속 링크가 열리려면 필요. localhost는 등록할 수 없었음)

### 3. 환경변수 고치고 다시 배포
- [ ] Vercel → Project → Settings → Environment Variables에서 `APP_BASE_URL=https://<배포 주소>`, `KAKAO_REDIRECT_URI=https://<배포 주소>/api/auth/kakao/callback`으로 수정
- [ ] Deployments → 최신 배포 **Redeploy**(환경변수는 다시 배포해야 반영됨)

### 4. 배포 주소에서 확인할 것
- [ ] `/` 로그인 화면, `/tour` 둘러보기, `/demo/home?scene=0` 시연이 열림(시연은 로그인·AI 없이 끝까지 재생)
- [ ] `/dev/saida`·`/dev/metro`·`/api/dev/cron`이 **404**(개발용은 배포에서 닫힘)
- [ ] 카카오로 로그인 → `/home`으로 돌아옴(KOE006이면 리다이렉트 URI가 다름)
- [ ] 설정 → 카톡 메시지 전송 동의 → 알림 켜기 → [나에게 테스트 메시지 보내기] → 카톡 '나와의 채팅방'에 도착하고 **메시지 속 링크가 배포 주소로 열림**
- [ ] 사이다 화면에서 [대화 파일 건네기]로 가상 대화(`public/demo/sample-team-chat.csv` 등) 정리 → 오른쪽 팀 현황 갱신·바뀐 곳 강조 → [이 파일 정리 되돌리기]
- [ ] 편지 모드로 다른 계정에게 편지 보내기 → 받는 계정 편지함에 순화본만 도착(익명이면 보낸 사람 없음)
- [ ] 팀 현황의 바뀐 결정 [확인했어요] → "N명 중 M명"만 보임
- [ ] Vercel → Project → Settings → **Cron Jobs**에 `/api/cron/reminders`(매일 UTC 0시 = 한국 9시대)가 보임(Hobby는 하루 1번까지)
- [ ] 휴대폰에서 열어 홈 화면에 추가 → 앱처럼(주소창 없이) 열림
- [ ] (공유 미리보기) 카톡에 배포 주소를 보내 미리보기 이미지가 뜨는지

### 참고
- Vercel Hobby 함수 실행 시간은 기본·최대 300초(fluid compute). AI 정리 한 묶음은 로컬에서 약 36초였다.
- 무료 AI(`openrouter/free`)는 하루 요청 한도를 함께 쓴다. 발표 전에는 실제 AI 대신 `/demo`(저장해 둔 결과)로 시연하는 것을 권한다.

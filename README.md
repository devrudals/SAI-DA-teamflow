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


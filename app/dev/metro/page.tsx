// 개발용: 노선도만 그려 보기(P4 ①). ?mode=stress 이면 주제 10개·역 50개. 배포에서는 404(app/dev/layout.tsx).
import { Suspense } from "react";
import { DevMetro } from "./DevMetro";

export default function DevMetroPage({ searchParams }: PageProps<"/dev/metro">) {
  return <Suspense fallback={null}><Inner searchParams={searchParams} /></Suspense>;
}

async function Inner({ searchParams }: { searchParams: PageProps<"/dev/metro">["searchParams"] }) {
  const sp = await searchParams;
  return <DevMetro stress={sp.mode === "stress"} />;
}

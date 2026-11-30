// 개발용: 코드로 그린 사이다와 기존 PNG 8종을 나란히 비교(설계 §3.1). 배포에서는 404(app/dev/layout.tsx).
import { Suspense } from "react";
import Image from "next/image";
import { SaidaCharacter } from "@/components/saida/Character";
import type { SaidaMood } from "@/components/Saida";
import { DevLive } from "./DevLive";

const MOODS: { mood: SaidaMood; label: string }[] = [
  { mood: "default", label: "기본" }, { mood: "hello", label: "인사" }, { mood: "thinking", label: "생각" }, { mood: "talking", label: "말하기" },
  { mood: "great", label: "신남" }, { mood: "alert", label: "주의" }, { mood: "worried", label: "걱정" }, { mood: "sleep", label: "졸림" },
];

const chunks = (n: number) => Array.from({ length: Math.ceil(MOODS.length / n) }, (_, i) => MOODS.slice(i * n, i * n + n));

export default function DevSaidaPage({ searchParams }: PageProps<"/dev/saida">) {
  return <Suspense fallback={null}><Compare searchParams={searchParams} /></Suspense>;
}

async function Compare({ searchParams }: { searchParams: PageProps<"/dev/saida">["searchParams"] }) {
  const sp = await searchParams;
  const size = Number(sp.size ?? 150);
  return (
    <main style={{ padding: 24, background: "#fcfff9", minHeight: "100dvh", fontFamily: "var(--font-sans)" }}>
      <DevLive />
      <h1 style={{ fontSize: 18, marginBottom: 12 }}>사이다 8종 비교 {size}px: 위 = 기존 PNG, 아래 = 코드로 그린 SVG (?size=320·150·56)</h1>
      {chunks(size >= 200 ? 4 : 8).map((row) => (
        <div key={row[0].mood} style={{ display: "grid", gridTemplateColumns: `repeat(${row.length}, ${Math.max(size, 64)}px)`, gap: 12, alignItems: "center", justifyItems: "center", marginBottom: 20 }}>
          {row.map((m) => <span key={`l-${m.mood}`} style={{ fontSize: 13 }}>{m.label}</span>)}
          {row.map((m) => <Image key={`p-${m.mood}`} src={`/brand/saida-${m.mood}.webp`} width={size} height={size} alt={`PNG ${m.label}`} />)}
          {row.map((m) => <SaidaCharacter key={`s-${m.mood}`} mood={m.mood} size={size} title={`SVG ${m.label}`} />)}
        </div>
      ))}
    </main>
  );
}

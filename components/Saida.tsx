"use client";

// 사이다 캐릭터. 상태를 알리는 자리에만 한 화면에 하나 쓰고, 같은 뜻의 글을 옆에 둔다.
// 그림은 코드로 그린 살아 움직이는 사이다(LiveSaida). 움직임 줄이기 설정이면 기존 PNG(public/brand)로 바뀐다.
// 장식이므로 스크린리더에서는 숨긴다(옆 글이 같은 내용을 전함).
import { useEffect, useId } from "react";
import { LiveSaida } from "@/components/saida/LiveSaida";
import { usePresence } from "@/lib/client/presence";

export type SaidaMood = "default" | "hello" | "thinking" | "talking" | "great" | "alert" | "worried" | "sleep";

export function Saida({ mood, size = 56 }: { mood: SaidaMood; size?: number; alt?: string }) {
  return <LiveSaida pose={mood} size={size} className="saida" />;
}

// 캐릭터 + 같은 뜻의 짧은 글. 따라다니는 작은 사이다가 있는 화면이면 글만 두고 표정을 그쪽으로 넘긴다.
export function StatusFigure({ mood, size = 56, children }: { mood: SaidaMood; size?: number; children: React.ReactNode }) {
  const { floating, setPose } = usePresence();
  const key = useId();
  useEffect(() => {
    if (!floating) return;
    setPose(key, mood);
    return () => setPose(key, null);
  }, [floating, key, mood, setPose]);
  return (
    <div className={`status-figure ${floating ? "is-text" : ""}`}>
      {!floating && <Saida mood={mood} size={size} />}
      <div>{children}</div>
    </div>
  );
}

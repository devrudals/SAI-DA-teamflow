"use client";

import { useMemo } from "react";
import { Metro } from "@/components/team/Metro";
import { DEMO_BOARD, DEMO_TODAY } from "@/lib/demo/board";
import { buildMetro, stressBoard } from "@/lib/model/metro";

export function DevMetro({ stress }: { stress: boolean }) {
  const today = stress ? "2026-11-20" : DEMO_TODAY;
  const metro = useMemo(() => buildMetro(stress ? stressBoard(10, 50) : DEMO_BOARD, today), [stress, today]);
  return (
    <main style={{ padding: 20, minHeight: "100dvh", fontFamily: "var(--font-sans)" }}>
      <h1 style={{ fontSize: 18, marginBottom: 10 }}>노선도 {stress ? "(주제 10개·역 50개)" : "(예시 데이터)"} — 역 {metro.stationCount}개, 줄 {metro.lines.length}개, 날짜 칸 {metro.days.length}개</h1>
      <Metro metro={metro} today={today} />
    </main>
  );
}

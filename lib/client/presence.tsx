"use client";

// 한 화면에 사이다는 하나(설계 §3.7). 팀 현황·편지함처럼 따라다니는 작은 사이다가 있는 화면에서는
// 상태 안내 자리(StatusFigure)가 그림을 그리지 않고, 그 표정을 작은 사이다에게 넘긴다.
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { SaidaMood } from "@/components/Saida";

type Presence = { floating: boolean; pose: SaidaMood | null; setPose: (key: string, mood: SaidaMood | null) => void };
const Ctx = createContext<Presence>({ floating: false, pose: null, setPose: () => {} });

export function PresenceProvider({ floating, children }: { floating: boolean; children: React.ReactNode }) {
  const [poses, setPoses] = useState<[string, SaidaMood][]>([]);
  const setPose = useCallback((key: string, mood: SaidaMood | null) => {
    setPoses((prev) => {
      const rest = prev.filter(([k]) => k !== key);
      return mood ? [...rest, [key, mood]] : rest;
    });
  }, []);
  const value = useMemo(() => ({ floating, pose: poses.length ? poses[poses.length - 1][1] : null, setPose }), [floating, poses, setPose]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePresence = () => useContext(Ctx);

"use client";

// 화면이 데이터를 받는 한 통로: 정식 화면은 API, /demo는 고정 예시 데이터(lib/demo/board.ts).
// 같은 부품이 두 곳에서 그대로 돌아가도록 '어디서 받는지'만 여기서 갈라진다. 예시 화면에서는 저장·발송하지 않는다.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Board } from "@/lib/model/board";
import type { MyNudge } from "@/lib/saida/brief";
import { DEMO_BOARD, DEMO_ME, DEMO_NUDGES, DEMO_TODAY } from "@/lib/demo/board";
import { api, useMyTeams, type MyTeam } from "./teams";

export type Source = { demo: boolean; base: string };
const Ctx = createContext<Source>({ demo: false, base: "" });

export function SourceProvider({ demo, children }: { demo: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={{ demo, base: demo ? "/demo" : "" }}>{children}</Ctx.Provider>;
}
export const useSource = () => useContext(Ctx);

const todaySeoul = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

// 오늘 날짜: 화면이 뜬 뒤 계산한다(그리는 중에 현재 시각을 읽으면 미리 렌더링이 깨짐). 예시 화면은 고정 날짜.
export function useToday() {
  const { demo } = useSource();
  const [today, setToday] = useState(demo ? DEMO_TODAY : "");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 뒤에만 현재 시각을 읽음
    if (!demo) setToday(todaySeoul());
  }, [demo]);
  return today;
}

export type Me = { id: string; nickname: string | null; kakao: { connected: boolean; talkMessageConsented?: boolean; notifyEnabled?: boolean } };

const DEMO_TEAM: MyTeam = { id: DEMO_BOARD.teamId, name: DEMO_BOARD.teamName, role: "leader", iConsented: true, consent: { members: 5, consented: 5 }, startDate: "2026-11-02", endDate: "2026-12-12" };

// 내 정보 + 내 팀 + 나에게 온 요청(본인만 보는 정보)
export function useMine() {
  const { demo } = useSource();
  const teams = useMyTeams(!demo);
  const [me, setMe] = useState<Me | null>(demo ? { id: DEMO_ME.userId, nickname: DEMO_ME.name, kakao: { connected: true, talkMessageConsented: true, notifyEnabled: true } } : null);
  const [nudges, setNudges] = useState<MyNudge[]>(demo ? DEMO_NUDGES : []);

  const load = useCallback(async () => {
    if (demo) return;
    const [m, n] = await Promise.all([api<Me>("/api/me"), api<{ items: MyNudge[] }>("/api/nudges")]);
    if (m.body.data) setMe(m.body.data);
    setNudges(n.body.data?.items ?? []);
  }, [demo]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 내 정보를 불러옴
    load();
  }, [load]);

  if (demo) return { state: "ready" as const, me, nudges, teams: [DEMO_TEAM], team: DEMO_TEAM, teamId: DEMO_TEAM.id, setTeamId: () => {}, reload: async () => {} };
  return { ...teams, me, nudges, reload: async () => { await Promise.all([teams.reload(), load()]); } };
}

// 팀 현황 한 번에
export function useBoard(teamId: string | null) {
  const { demo } = useSource();
  const [board, setBoard] = useState<Board | null>(demo ? DEMO_BOARD : null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (demo || !teamId) return;
    setFailed(false);
    const r = await api<Board>(`/api/teams/${teamId}/board`);
    if (r.body.data) setBoard(r.body.data);
    else setFailed(true);
  }, [demo, teamId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 팀이 바뀌면 팀 현황을 다시 불러옴
    load();
  }, [load]);

  return { board: board && (demo || board.teamId === teamId) ? board : null, failed, reload: load };
}

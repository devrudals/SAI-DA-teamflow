"use client";

// 로그인 후 화면들이 함께 쓰는 "지금 보고 있는 팀". 고른 팀은 이 브라우저에만 기억한다(편의 기능이라 저장이 안 돼도 첫 팀으로 보여 줌).
import { useCallback, useEffect, useState } from "react";

export type MyTeam = { id: string; name: string; role: "leader" | "member"; iConsented: boolean; consent: { members: number; consented: number }; startDate: string | null; endDate: string | null };
export type Api<T> = { status: "ok" | "error"; data: T | null; message: string };

const KEY = "saida.teamId";

export async function api<T>(path: string, init?: RequestInit): Promise<{ http: number; body: Api<T> }> {
  try {
    const r = await fetch(path, init);
    return { http: r.status, body: (await r.json()) as Api<T> };
  } catch {
    return { http: 0, body: { status: "error", data: null, message: "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요." } };
  }
}
export const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

function readSaved() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}
function save(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // 저장할 수 없는 환경(사생활 보호 모드 등)이면 이번 화면에서만 기억한다
  }
}

// enabled=false면 불러오지 않는다(예시 화면)
export function useMyTeams(enabled = true) {
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [teams, setTeams] = useState<MyTeam[]>([]);
  const [teamId, setTeamIdState] = useState("");

  const reload = useCallback(async () => {
    const r = await api<{ items: MyTeam[] }>("/api/teams");
    if (r.http === 401) return setState("signed-out");
    if (r.body.status !== "ok" || !r.body.data) return setState("error");
    const items = r.body.data.items;
    setTeams(items);
    setTeamIdState((cur) => {
      const want = cur || readSaved();
      return items.some((t) => t.id === want) ? want : (items[0]?.id ?? "");
    });
    setState("ready");
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 마운트 때 서버에서 내 팀을 불러옴
    if (enabled) reload();
  }, [reload, enabled]);

  const setTeamId = useCallback((id: string) => {
    save(id);
    setTeamIdState(id);
  }, []);

  return { state, teams, teamId, team: teams.find((t) => t.id === teamId) ?? null, setTeamId, reload };
}

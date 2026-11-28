"use client";

// 2단계 화면 상태 미리보기(로딩·빈 화면·오류·동의 미완료·알림 미동의)를 전환하는 컨텍스트.
// 실제 데이터가 연결되면 이 컨텍스트 대신 API 응답 상태를 쓴다.

import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type ScreenState = "normal" | "loading" | "empty" | "error";

export type DemoState = {
  screen: ScreenState;
  consentIncomplete: boolean; // 팀원 중 대화 분석 미동의자가 있음
  kakaoNotConsented: boolean; // 내가 카톡 메시지 전송(talk_message)에 동의하지 않음
};

const DEFAULT_STATE: DemoState = { screen: "normal", consentIncomplete: false, kakaoNotConsented: false };
const STORAGE_KEY = "saida-demo-state";

type Ctx = DemoState & { set: (patch: Partial<DemoState>) => void };

const DemoStateContext = createContext<Ctx | null>(null);

export function DemoStateProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<DemoState>(DEFAULT_STATE);

  // 저장된 미리보기 상태는 마운트 후에 읽어 서버 렌더와 어긋나지 않게 한다.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 브라우저 저장소는 마운트 후에만 읽을 수 있음
      if (raw) setState({ ...DEFAULT_STATE, ...JSON.parse(raw) });
    } catch {
      // 저장소를 쓸 수 없으면 기본 상태로 둔다.
    }
  }, []);

  const set = useCallback((patch: Partial<DemoState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // 무시
      }
      return next;
    });
  }, []);

  return <DemoStateContext.Provider value={{ ...state, set }}>{children}</DemoStateContext.Provider>;
}

export function useDemoState(): Ctx {
  const ctx = useContext(DemoStateContext);
  if (!ctx) throw new Error("useDemoState는 DemoStateProvider 안에서만 쓸 수 있습니다.");
  return ctx;
}

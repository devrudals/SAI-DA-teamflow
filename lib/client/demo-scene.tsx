"use client";

// /demo 시연 재생(설계 §8.1)의 장면 상태. 정식 화면에서는 null(아무것도 바꾸지 않음).
// 시연에서는 AI·서버를 부르지 않고, 미리 저장한 결과(lib/demo/scenario.ts)로 화면 상태만 바꾼다.
import { createContext, useContext } from "react";
import type { Board } from "@/lib/model/board";

export type DemoScene = {
  board: Board;
  ack: (decisionId: string, on: boolean) => void;
};
export const DemoSceneCtx = createContext<DemoScene | null>(null);
export const useDemoScene = () => useContext(DemoSceneCtx);

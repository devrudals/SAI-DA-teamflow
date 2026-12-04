"use client";

// /demo 시연 재생(설계 §8.1)의 장면 상태. 정식 화면에서는 null(아무것도 바꾸지 않음).
// AI·서버를 부르지 않고 미리 저장한 결과(lib/demo/scenario.ts)로 화면 상태만 바꾼다. 장면은 이 탭(sessionStorage)에만 기억한다.
// /demo/home?scene=N 으로 그 장면부터 볼 수 있다(/tour의 바로가기).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Board } from "@/lib/model/board";
import { DEMO_REVIEW_ITEMS, DEMO_START, LAST_SCENE, SCENES, demoBoard, type DemoReviewDecision, type DemoState } from "@/lib/demo/scenario";

export type DemoScene = {
  scene: number;
  name: string;
  board: Board;
  reviews: Record<string, DemoReviewDecision>;
  submitted: boolean;
  markedDone: boolean;
  resetCount: number;
  goto: (n: number) => void;
  next: () => void;
  reset: () => void;
  ack: (decisionId: string, on: boolean) => void;
  decideReview: (id: string, d: DemoReviewDecision) => void;
  approveAllQuick: () => void;
  submitDemo: () => void;
  markDemoDone: () => void;
  startedAt: number | null; // 시연 시작 시각(발표 시간 재기용, 화면에만)
  elapsedSec: number | null; // 시작부터 마지막 장면까지 걸린 초
};
export const DemoSceneCtx = createContext<DemoScene | null>(null);
export const useDemoScene = () => useContext(DemoSceneCtx);

const KEY = "saida.demo.scene";

export function DemoSceneProvider({ children }: { children: React.ReactNode }) {
  const [st, setSt] = useState<DemoState>(DEMO_START);
  const [resetCount, setResetCount] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number | null>(null);
  // 마지막 장면에 닿으면 걸린 시간을 한 번 잰다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 장면이 바뀐 뒤 시각을 읽음
    if (st.scene === LAST_SCENE && startedAt && elapsedSec === null) setElapsedSec(Math.round((Date.now() - startedAt) / 1000));
  }, [st.scene, startedAt, elapsedSec]);

  useEffect(() => {
    // 주소의 ?scene=N 이 있으면 그 장면부터, 없으면 이 탭에서 보던 장면
    const q = new URLSearchParams(window.location.search).get("scene");
    let saved: DemoState | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { /* 없음 */ }
    const n = q !== null && /^\d$/.test(q) ? Math.min(LAST_SCENE, Number(q)) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 화면이 뜬 뒤 주소·브라우저 저장소를 한 번 읽음
    if (n !== null) { setSt({ ...DEMO_START, scene: n }); setResetCount((c) => c + 1); }
    else if (saved && typeof saved.scene === "number") {
      setSt({ ...DEMO_START, ...saved, reviews: saved.reviews ?? {}, scene: Math.min(LAST_SCENE, Math.max(0, Number(saved.scene) || 0)) });
    }
  }, []);
  useEffect(() => {
    try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 저장 못 하면 이번 화면에서만 */ }
  }, [st]);

  const goto = useCallback((n: number) => {
    setSt((s) => ({ ...s, scene: Math.max(0, Math.min(LAST_SCENE, n)) }));
    if (n === 1) setStartedAt((t) => t ?? Date.now());
  }, []);
  const next = useCallback(() => setSt((s) => {
    if (s.scene === 0) setStartedAt(Date.now());
    return { ...s, scene: Math.min(LAST_SCENE, s.scene + 1) };
  }), []);
  const reset = useCallback(() => {
    setSt(DEMO_START);
    setStartedAt(null);
    setElapsedSec(null);
    setResetCount((c) => c + 1);
    try { sessionStorage.removeItem("saida.chat.T-demo"); } catch { /* 없음 */ }
  }, []);
  const ack = useCallback((_id: string, on: boolean) => setSt((s) => ({ ...s, acked: on })), []);
  const decideReview = useCallback((id: string, d: DemoReviewDecision) => setSt((s) => ({ ...s, reviews: { ...s.reviews, [id]: d } })), []);
  const approveAllQuick = useCallback(() => setSt((s) => {
    const next = { ...s.reviews };
    for (const item of DEMO_REVIEW_ITEMS) if (item.quick && !next[item.id]) next[item.id] = { action: "approve", mode: "new" };
    return { ...s, reviews: next };
  }), []);
  const submitDemo = useCallback(() => setSt((s) => ({ ...s, submitted: true })), []);
  const markDemoDone = useCallback(() => setSt((s) => ({ ...s, markedDone: true })), []);

  const value = useMemo<DemoScene>(() => ({
    scene: st.scene,
    name: SCENES[st.scene],
    board: demoBoard(st),
    reviews: st.reviews,
    submitted: st.submitted,
    markedDone: st.markedDone,
    resetCount,
    goto,
    next,
    reset,
    ack,
    decideReview,
    approveAllQuick,
    submitDemo,
    markDemoDone,
    startedAt,
    elapsedSec,
  }), [st, resetCount, goto, next, reset, ack, decideReview, approveAllQuick, submitDemo, markDemoDone, startedAt, elapsedSec]);
  return <DemoSceneCtx.Provider value={value}>{children}</DemoSceneCtx.Provider>;
}

// 발표자용 조작(예시 데이터 배너 안): 지금 장면, [다음 장면](건너뛰기), [처음부터 다시]
export function DemoControls() {
  const s = useDemoScene();
  if (!s) return null;
  return (
    <span className="demo-controls" role="group" aria-label="시연 조작">
      <span className="demo-scene num" aria-live="polite">시연 {s.scene}/{LAST_SCENE} {s.name}</span>
      <button type="button" className="demo-ctl" onClick={s.next} disabled={s.scene >= LAST_SCENE}>다음 장면</button>
      <button type="button" className="demo-ctl" onClick={s.reset}>처음부터 다시</button>
    </span>
  );
}

"use client";

// /demo 시연 재생(설계 §8.1)의 장면 상태. 정식 화면에서는 null(아무것도 바꾸지 않음).
// AI·서버를 부르지 않고 미리 저장한 결과(lib/demo/scenario.ts)로 화면 상태만 바꾼다. 장면은 이 탭(sessionStorage)에만 기억한다.
// /demo/home?scene=N 으로 그 장면부터 볼 수 있다(/tour의 바로가기).
// P12 발표용: ?present=1이면 발표 모드(말풍선 바로 표시·상태 미리보기 숨김·상단 자막, C로 자막 켜고 끄기).
// 키보드(입력칸에 쓰는 중에는 무시): →·Space·PageDown 다음, ←·PageUp 이전, R 처음부터, 0~7 그 장면.
// 장면이 바뀌면 핵심 요소로 부드럽게 스크롤하고 2초 동안 사방 연두색 테두리로 강조(움직임 줄이기면 바로).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Board } from "@/lib/model/board";
import { CAPTIONS, DEMO_REVIEW_ITEMS, DEMO_START, LAST_SCENE, SCENES, SPOTLIGHT, demoBoard, justApprovedIds, type DemoReviewDecision, type DemoState } from "@/lib/demo/scenario";

export type DemoScene = {
  scene: number;
  name: string;
  board: Board;
  reviews: Record<string, DemoReviewDecision>;
  submitted: boolean;
  markedDone: boolean;
  resetCount: number;
  present: boolean; // 발표 모드(?present=1)
  captions: boolean; // 발표 모드 상단 자막(C로 켜고 끔)
  justApproved: Set<string>; // 장면 3에서 승인해 들어온 업무(장면 3·4 동안 '방금 승인')
  goto: (n: number) => void;
  next: () => void;
  prev: () => void;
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

// 가장 가까운 '스크롤되는 칸'(대화·팀 현황 패널, 없으면 창)만 움직여 요소를 가운데로. scrollIntoView는 overflow:hidden인 앱 틀까지 밀어
// 상단 바가 잘릴 수 있어 쓰지 않는다
function scrollToCenter(el: Element, reduce: boolean) {
  const behavior: ScrollBehavior = reduce ? "auto" : "smooth";
  let box: HTMLElement | null = el.parentElement;
  while (box && box !== document.body) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === "auto" || oy === "scroll") && box.scrollHeight > box.clientHeight + 1) break;
    box = box.parentElement;
  }
  const r = el.getBoundingClientRect();
  if (box && box !== document.body) {
    const b = box.getBoundingClientRect();
    box.scrollTo({ top: box.scrollTop + (r.top - b.top) - (b.height - r.height) / 2, behavior });
  } else {
    window.scrollTo({ top: window.scrollY + r.top - (window.innerHeight - r.height) / 2, behavior });
  }
}

export function DemoSceneProvider({ children }: { children: React.ReactNode }) {
  const [st, setSt] = useState<DemoState>(DEMO_START);
  const [resetCount, setResetCount] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number | null>(null);
  const [present, setPresent] = useState(false);
  const [captions, setCaptions] = useState(true);
  // 마지막 장면에 닿으면 걸린 시간을 한 번 잰다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 장면이 바뀐 뒤 시각을 읽음
    if (st.scene === LAST_SCENE && startedAt && elapsedSec === null) setElapsedSec(Math.round((Date.now() - startedAt) / 1000));
  }, [st.scene, startedAt, elapsedSec]);

  useEffect(() => {
    // 주소의 ?scene=N 이 있으면 그 장면부터, 없으면 이 탭에서 보던 장면
    const params = new URLSearchParams(window.location.search);
    const q = params.get("scene");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 화면이 뜬 뒤 주소(발표 모드·장면)·브라우저 저장소를 한 번 읽음
    if (params.get("present") === "1") setPresent(true);
    let saved: DemoState | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { /* 없음 */ }
    const n = q !== null && /^\d$/.test(q) ? Math.min(LAST_SCENE, Number(q)) : null;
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
  const prev = useCallback(() => setSt((s) => ({ ...s, scene: Math.max(0, s.scene - 1) })), []);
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

  // 키보드 조작(입력칸·선택칸·편집 가능한 곳에 쓰는 중이거나 조합 키를 누르면 무시)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (document.querySelector("dialog[open]")) return; // 역 상세 창이 열려 있으면 창 안 조작 우선
      const k = e.key;
      if (k === "ArrowRight" || k === " " || k === "PageDown") { e.preventDefault(); if (st.scene === 0) setStartedAt(Date.now()); goto(st.scene + 1); }
      else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); prev(); }
      else if (k === "r" || k === "R") { e.preventDefault(); reset(); }
      else if (/^[0-7]$/.test(k)) { e.preventDefault(); goto(Number(k)); }
      else if ((k === "c" || k === "C") && present) { e.preventDefault(); setCaptions((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [st.scene, goto, prev, reset, present]);

  // 핵심 강조: 화면이 다 그려진 뒤(조금 기다림) 보이는 요소를 차례로(1.2초 간격) 스크롤하고 각각 2초 동안 테두리
  useEffect(() => {
    const sels = SPOTLIGHT[st.scene] ?? [];
    if (!sels.length) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
    const timers: number[] = [];
    timers.push(window.setTimeout(() => {
      const found = sels.map((q) => document.querySelector(q)).filter((x): x is Element => !!x)
        // 노선도 역은 SVG 안이라 테두리가 안 보이므로 그 노선도 칸(HTML)을 강조
        .map((el) => (el instanceof SVGElement ? (el.closest("svg")?.parentElement ?? el) : el))
        // 숨은 요소(좁은 화면에서 접힌 팀 현황 등)는 건너뜀
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; });
      found.forEach((el, i) => timers.push(window.setTimeout(() => {
        scrollToCenter(el, reduce);
        el.classList.add("demo-spot");
        timers.push(window.setTimeout(() => el.classList.remove("demo-spot"), 2000));
      }, i * 1200)));
    }, 500));
    return () => { timers.forEach((t) => window.clearTimeout(t)); document.querySelectorAll(".demo-spot").forEach((el) => el.classList.remove("demo-spot")); };
  }, [st.scene, resetCount]);

  const board = useMemo(() => demoBoard(st), [st]);
  const value = useMemo<DemoScene>(() => ({
    scene: st.scene,
    name: SCENES[st.scene],
    board,
    reviews: st.reviews,
    submitted: st.submitted,
    markedDone: st.markedDone,
    resetCount,
    present,
    captions,
    justApproved: justApprovedIds(st, board),
    goto,
    next,
    prev,
    reset,
    ack,
    decideReview,
    approveAllQuick,
    submitDemo,
    markDemoDone,
    startedAt,
    elapsedSec,
  }), [st, board, resetCount, present, captions, goto, next, prev, reset, ack, decideReview, approveAllQuick, submitDemo, markDemoDone, startedAt, elapsedSec]);
  return <DemoSceneCtx.Provider value={value}>{children}</DemoSceneCtx.Provider>;
}

// 발표자용 조작(예시 데이터 배너 안): 지금 장면, [이전]·[다음 장면](건너뛰기), [처음부터 다시], 발표 모드면 큰 자막
export function DemoControls() {
  const s = useDemoScene();
  // 발표 모드: 자막 때문에 커진 상단 바 높이를 레이아웃 기준(--banner-h)으로 써서 아래 메뉴·내용과 겹치지 않게
  const on = !!s?.present && !!s?.captions;
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".demo-banner");
    if (!on || !el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--banner-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--banner-h"); };
  }, [on]);
  if (!s) return null;
  return (
    <span className="demo-controls" role="group" aria-label="시연 조작">
      <span className="demo-scene num" aria-live="polite">시연 {s.scene}/{LAST_SCENE} {s.name}</span>
      {s.present && s.captions && <span className="demo-caption" aria-live="polite">{CAPTIONS[s.scene]}</span>}
      <button type="button" className="demo-ctl" onClick={s.prev} disabled={s.scene <= 0}>이전</button>
      <button type="button" className="demo-ctl" onClick={s.next} disabled={s.scene >= LAST_SCENE}>다음 장면</button>
      <button type="button" className="demo-ctl" onClick={s.reset}>처음부터 다시</button>
    </span>
  );
}

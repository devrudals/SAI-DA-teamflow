"use client";

// /demo '따라 보는 시연'(P13). 정식 화면에서는 null(아무것도 바꾸지 않음). AI·서버를 부르지 않고 저장해 둔 결과(lib/demo/*)로 화면만 바꾼다.
// - 시연 상태 = 1번부터 n번 단계까지 실행한 결과(lib/demo/steps.ts flowAt). ←로 돌아가도 앞으로 갈 때와 같은 화면.
// - '다음'(→·Space·PageDown·리모컨)을 누르면 가짜 커서가 대상 요소로 움직여 누르고·쓰고·끌어 놓은 뒤 그 단계의 시연 동작을 적용한다.
//   Shift+→ = 애니메이션 없이 결과만, ←·PageUp = 이전 단계, R = 처음부터, 0~7 = 그 장(예전 장면 번호)의 첫 단계, A = 자동 재생 켜고 끄기,
//   C = 발표 모드 자막 켜고 끄기. 입력칸·선택칸·편집 가능한 곳에 쓰는 중이거나 조합 키를 누르면 무시.
// - ?present=1 발표 모드(말풍선 바로·상태 미리보기 숨김·큰 자막), ?scene=N은 그 장의 첫 단계로. 단계는 이 탭(sessionStorage)에만 기억한다.
// - 움직임 줄이기 설정이면 커서는 바로 이동하고 타이핑 없이 글이 바로 나온다.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import type { Board } from "@/lib/model/board";
import { demoBoard, justApprovedIds, type DemoReviewDecision } from "@/lib/demo/scenario";
import { CHAPTERS, SCENE_TO_STEP, STEPS, STEP_COUNT, flowAt, stepForFx, type Act, type FlowState } from "@/lib/demo/steps";

type Live = { field: "chat" | "sub"; value: string };
export type DemoScene = {
  scene: number; // 화면 분기용 예전 장면 번호(0~7)
  name: string; // 지금 장 이름
  board: Board;
  flow: FlowState;
  step: number; // 끝난 단계 수(1~N)
  running: boolean;
  auto: boolean;
  live: Live | null; // 타이핑 중인 글(입력칸이 이 값을 먼저 보여 줌)
  reviews: Record<string, DemoReviewDecision>;
  submitted: boolean;
  markedDone: boolean;
  resetCount: number;
  present: boolean;
  captions: boolean;
  justApproved: Set<string>;
  goto: (scene: number) => void;
  next: () => void;
  prev: () => void;
  reset: () => void;
  tryFx: (fx: string) => void; // 마우스로 시연 버튼을 누르면: 다음 단계가 그 동작이면 넘어감
  ack: (decisionId: string, on: boolean) => void;
  decideReview: (id: string, d: DemoReviewDecision) => void;
  approveAllQuick: () => void;
  submitDemo: () => void;
  markDemoDone: () => void;
  startedAt: number | null;
  elapsedSec: number | null;
};
export const DemoSceneCtx = createContext<DemoScene | null>(null);
export const useDemoScene = () => useContext(DemoSceneCtx);

const KEY = "saida.demo.flow";
const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduce";
// 대상 이름 → 선택자. "a|b"는 앞에서부터 보이는 것(좁은 화면에서 오른쪽 팀 현황이 없을 때 요약 카드 등)
const sel = (t: string) => t.split("|").map((x) => (x === "metro-new" ? ".metro-st.is-new, .metro-vst.is-new" : `[data-demo-target="${x}"]`));
const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden"; };

// 대상이 화면에 그려질 때까지 기다린다(화면 이동 직후 등, 최대 4초). 못 찾으면 null(그 행동은 애니메이션 없이 적용)
async function find(target: string, alive: () => boolean): Promise<Element | null> {
  for (let i = 0; i < 40 && alive(); i++) {
    for (const q of sel(target)) { const el = [...document.querySelectorAll(q)].find(visible); if (el) return el; }
    await sleep(100);
  }
  // 점검용: 못 찾은 대상 이름을 남긴다(Playwright 점검이 읽음, 화면에는 영향 없음)
  if (alive()) { const w = window as unknown as { __saidaDemoMiss?: string[] }; (w.__saidaDemoMiss ??= []).push(target); }
  return null;
}

// 가장 가까운 스크롤 칸(세로·가로)만 움직여 요소를 가운데로(scrollIntoView는 overflow:hidden인 앱 틀까지 밀어 상단 바가 잘릴 수 있음)
function scrollToCenter(el: Element, smooth: boolean) {
  const behavior: ScrollBehavior = smooth ? "smooth" : "auto";
  let moved = false;
  for (const axis of ["y", "x"] as const) {
    let box: HTMLElement | null = el.parentElement;
    while (box && box !== document.body) {
      const st = getComputedStyle(box);
      const o = axis === "y" ? st.overflowY : st.overflowX;
      const over = axis === "y" ? box.scrollHeight > box.clientHeight + 1 : box.scrollWidth > box.clientWidth + 1;
      if ((o === "auto" || o === "scroll") && over) break;
      box = box.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (box && box !== document.body) {
      const b = box.getBoundingClientRect();
      const before = axis === "y" ? box.scrollTop : box.scrollLeft;
      const to = axis === "y" ? before + (r.top - b.top) - (b.height - r.height) / 2 : before + (r.left - b.left) - (b.width - r.width) / 2;
      if (Math.abs(to - before) > 2) { box.scrollTo(axis === "y" ? { top: to, behavior } : { left: to, behavior }); moved = true; }
    } else if (axis === "y" && (r.top < 80 || r.bottom > window.innerHeight - 20)) {
      window.scrollTo({ top: window.scrollY + r.top - (window.innerHeight - r.height) / 2, behavior });
      moved = true;
    }
  }
  return moved;
}

// 2초 강조(노선도 역처럼 SVG 안이면 그 노선도 칸을)
function spot(el: Element) {
  const box = el instanceof SVGElement ? (el.closest("svg")?.parentElement ?? el) : el;
  box.classList.add("demo-spot");
  window.setTimeout(() => box.classList.remove("demo-spot"), 2000);
}

type Cursor = { x: number; y: number; show: boolean; press: number; dur: number; ghost: string | null };

export function DemoSceneProvider({ children }: { children: React.ReactNode }) {
  const [n, setN] = useState(1);
  const [part, setPart] = useState(0);
  const [running, setRunning] = useState(false);
  const [auto, setAuto] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [cursor, setCursor] = useState<Cursor>({ x: -60, y: -60, show: false, press: 0, dur: 0, ghost: null });
  const [present, setPresent] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [resetCount, setResetCount] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const runId = useRef(0);
  const nRef = useRef(1);
  const runningRef = useRef(false);
  const cursorRef = useRef(cursor);
  useEffect(() => { nRef.current = n; }, [n]);
  useEffect(() => { cursorRef.current = cursor; }, [cursor]);

  const flow = useMemo(() => flowAt(n, part), [n, part]);
  const board = useMemo(() => demoBoard(flow), [flow]);

  // 주소(?present=1, ?scene=N)와 이 탭에서 보던 단계를 한 번 읽는다
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let saved: { n?: number } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { /* 없음 */ }
    const q = params.get("scene");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 화면이 뜬 뒤 주소·브라우저 저장소를 한 번 읽음
    if (params.get("present") === "1") setPresent(true);
    if (q !== null && /^\d$/.test(q)) setN(SCENE_TO_STEP[Number(q)] ?? 1);
    else if (saved && typeof saved.n === "number") setN(Math.max(1, Math.min(STEP_COUNT, saved.n)));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(KEY, JSON.stringify({ n })); } catch { /* 저장 못 하면 이번 화면에서만 */ }
  }, [n, ready]);

  // 화면 전환: 시연 상태의 화면(page)이 바뀔 때만 그 주소로 이동한다(사람이 메뉴를 직접 누르면 그대로 둠)
  const router = useRouter();
  const pathname = usePathname();
  const lastPage = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const want = `/demo/${flow.page}`;
    if (lastPage.current === null) { lastPage.current = flow.page; if (pathname === want || pathname === "/demo") return; }
    if (lastPage.current === flow.page && pathname === want) return;
    lastPage.current = flow.page;
    if (pathname !== want) router.push(`${want}${window.location.search}`);
  }, [flow.page, ready, pathname, router]);

  const stop = useCallback(() => { runId.current++; runningRef.current = false; setRunning(false); setLive(null); setCursor((c) => ({ ...c, ghost: null })); }, []);

  // 커서를 요소 가운데로(움직임 줄이기면 바로)
  const moveTo = useCallback(async (el: Element, alive: () => boolean, ms?: number) => {
    const smooth = !reduced();
    if (scrollToCenter(el, smooth)) await sleep(smooth ? 450 : 30);
    if (!alive()) return;
    const r = el.getBoundingClientRect();
    const x = r.left + Math.min(r.width / 2, 80), y = r.top + r.height / 2;
    const c = cursorRef.current;
    const dist = c.show ? Math.hypot(x - c.x, y - c.y) : 0;
    const dur = !smooth || !c.show ? 0 : ms ?? Math.min(900, 300 + dist * 0.7);
    setCursor((k) => ({ ...k, x, y, show: true, dur }));
    await sleep(dur + 40);
  }, []);
  const press = useCallback(async () => { setCursor((k) => ({ ...k, press: k.press + 1 })); await sleep(reduced() ? 60 : 320); }, []);

  const animate = useCallback(async (a: Act, alive: () => boolean) => {
    const fast = reduced();
    if (a.kind === "wait") { await sleep(fast ? Math.min(a.ms ?? 0, 1500) : a.ms ?? 0); return; }
    const el = a.target ? await find(a.target, alive) : null;
    if (!el || !alive()) return;
    if (a.kind === "view") { await moveTo(el, alive); spot(el); await sleep(fast ? 300 : 900); return; }
    if (a.kind === "click") { await moveTo(el, alive); await press(); return; }
    if (a.kind === "type") {
      await moveTo(el, alive); await press();
      const text = a.text ?? "";
      if (fast) { setLive({ field: a.field ?? "chat", value: text }); return; }
      for (let k = 1; k <= text.length && alive(); k++) { setLive({ field: a.field ?? "chat", value: text.slice(0, k) }); await sleep(text.length > 40 ? 32 : 55); }
      return;
    }
    if (a.kind === "drag") {
      await moveTo(el, alive); await press();
      const dst = a.to ? await find(a.to, alive) : null;
      if (!dst || !alive()) return;
      setCursor((k) => ({ ...k, ghost: a.label ?? "" }));
      await moveTo(dst, alive, fast ? 0 : 1000);
      await press();
      setCursor((k) => ({ ...k, ghost: null }));
    }
  }, [moveTo, press]);

  // 다음 단계 실행(instant면 애니메이션 없이 결과만)
  const runNext = useCallback(async (instant = false) => {
    const cur = nRef.current;
    if (cur >= STEP_COUNT) return;
    if (cur === 1) setStartedAt((t) => t ?? Date.now());
    const id = ++runId.current;
    const alive = () => runId.current === id;
    if (instant) { stop(); setPart(0); setN(cur + 1); return; }
    runningRef.current = true;
    setRunning(true);
    const acts = STEPS[cur].acts;
    for (let i = 0; i < acts.length; i++) {
      // '보기'는 결과를 먼저 반영하고 그 화면을 본다. 누르기·쓰기·끌어 놓기·기다리기는 애니메이션 뒤에 반영
      const before = acts[i].kind === "view";
      if (before) { setPart(i + 1); await sleep(200); if (!alive()) return; }
      await animate(acts[i], alive);
      if (!alive()) return;
      if (!before) { setPart(i + 1); setLive(null); await sleep(140); } // 화면이 바뀐 상태를 그릴 시간
      if (!alive()) return;
    }
    runningRef.current = false;
    setRunning(false);
    setPart(0);
    setN(cur + 1);
  }, [animate, stop]);

  const finishNow = useCallback(() => { const cur = nRef.current; stop(); setPart(0); setN(Math.min(STEP_COUNT, cur + 1)); }, [stop]);
  const jump = useCallback((to: number) => { stop(); setPart(0); setN(Math.max(1, Math.min(STEP_COUNT, to))); }, [stop]);
  const prev = useCallback(() => { const wasRunning = runningRef.current; stop(); setPart(0); setN((v) => (wasRunning ? v : Math.max(1, v - 1))); }, [stop]);
  const reset = useCallback(() => {
    stop(); setAuto(false); setPart(0); setN(1); setStartedAt(null); setElapsedSec(null); setResetCount((c) => c + 1);
    setCursor({ x: -60, y: -60, show: false, press: 0, dur: 0, ghost: null });
  }, [stop]);
  const tryFx = useCallback((fx: string) => { if (runningRef.current) return; const t = stepForFx(fx, nRef.current); if (t) jump(t); }, [jump]);
  const goto = useCallback((scene: number) => jump(SCENE_TO_STEP[scene] ?? 1), [jump]);
  const next = useCallback(() => { if (!runningRef.current) void runNext(false); }, [runNext]);

  // 마지막 단계에 닿으면 걸린 시간을 한 번 잰다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 단계가 바뀐 뒤 시각을 읽음
    if (n === STEP_COUNT && startedAt && elapsedSec === null) setElapsedSec(Math.round((Date.now() - startedAt) / 1000));
  }, [n, startedAt, elapsedSec]);

  // 자동 재생: 단계가 끝나면 그 단계의 시간만큼 기다렸다 다음으로(마지막 단계에서 멈춤)
  useEffect(() => {
    if (!auto || running) return;
    if (n >= STEP_COUNT) { const t = window.setTimeout(() => setAuto(false), 0); return () => window.clearTimeout(t); }
    const t = window.setTimeout(() => void runNext(false), STEPS[n - 1].ms);
    return () => window.clearTimeout(t);
  }, [auto, running, n, runNext]);

  // 키보드
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      const k = e.key;
      if (k === "ArrowRight" || k === " " || k === "PageDown") {
        e.preventDefault();
        if (e.shiftKey) { if (runningRef.current) finishNow(); else void runNext(true); }
        else if (!runningRef.current) void runNext(false);
      } else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); prev(); }
      else if (k === "r" || k === "R") { e.preventDefault(); reset(); }
      else if (/^[0-7]$/.test(k)) { e.preventDefault(); goto(Number(k)); }
      else if (k === "a" || k === "A") { e.preventDefault(); setAuto((v) => { if (!v && nRef.current === 1) setStartedAt(Date.now()); return !v; }); }
      else if ((k === "c" || k === "C") && present) { e.preventDefault(); setCaptions((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runNext, finishNow, prev, reset, goto, present]);

  const value = useMemo<DemoScene>(() => ({
    scene: flow.scene,
    name: CHAPTERS[STEPS[Math.min(STEP_COUNT, n) - 1].chapter],
    board,
    flow,
    step: n,
    running,
    auto,
    live,
    reviews: flow.reviews,
    submitted: flow.submitted,
    markedDone: flow.markedDone,
    resetCount,
    present,
    captions,
    justApproved: justApprovedIds(flow, board),
    goto,
    next,
    prev,
    reset,
    tryFx,
    ack: () => tryFx("ack"),
    decideReview: () => tryFx("review"),
    approveAllQuick: () => tryFx("quick"),
    submitDemo: () => tryFx("submit"),
    markDemoDone: () => tryFx("done"),
    startedAt,
    elapsedSec,
  }), [flow, board, n, running, auto, live, resetCount, present, captions, goto, next, prev, reset, tryFx, startedAt, elapsedSec]);

  return (
    <DemoSceneCtx.Provider value={value}>
      {children}
      <DemoCursor c={cursor} />
    </DemoSceneCtx.Provider>
  );
}

// 가짜 커서: 사이다 연두색 동그라미 + 화살표. 누르면 물결. 역 상세 창(dialog)이 열려 있으면 그 안에 그려야 창 위에 보인다
function DemoCursor({ c }: { c: Cursor }) {
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 커서를 그릴 곳(열린 창 또는 문서)을 고름
    setHost(document.querySelector("dialog[open]") ?? document.body);
  }, [c.x, c.y, c.press, c.show]);
  if (!host || !c.show) return null;
  return createPortal(
    <div className="demo-cursor" aria-hidden="true" style={{ transform: `translate(${c.x}px, ${c.y}px)`, transitionDuration: `${c.dur}ms` }}>
      <span key={c.press} className={`demo-cursor-ripple ${c.press ? "is-on" : ""}`} />
      <span className="demo-cursor-dot" />
      <svg className="demo-cursor-arrow" width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 17 L7.5 13 L10.5 20 L13 19 L10 12 L16 12 Z" fill="#104d39" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" /></svg>
      {c.ghost !== null && <span className="demo-cursor-ghost">{c.ghost}</span>}
    </div>,
    host,
  );
}

// 위쪽 진행 막대(예시 데이터 배너 안): 장 이름 + 단계 n/N, 장별 칸, 자막, [이전]·[다음]·[처음부터]·[자동 재생]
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
  const step = STEPS[s.step - 1];
  const cur = s.running ? Math.min(STEP_COUNT, s.step + 1) : s.step;
  const curStep = STEPS[cur - 1];
  return (
    <span className="demo-controls" role="group" aria-label="시연 조작" data-running={s.running ? "1" : "0"} data-step={s.step}>
      {s.present && s.captions && <span className="demo-caption" aria-live="polite">{curStep.caption}</span>}
      <span className="demo-progress" aria-label={`${CHAPTERS[curStep.chapter]} 장, 단계 ${cur}/${STEP_COUNT}`}>
        <span className="demo-scene num">{curStep.chapter + 1}장 {CHAPTERS[curStep.chapter]} <span className="muted">단계 {cur}/{STEP_COUNT}</span></span>
        <span className="demo-bar" aria-hidden="true">
          {CHAPTERS.map((c, i) => {
            const steps = STEPS.filter((x) => x.chapter === i).length;
            const done = STEPS.slice(0, cur).filter((x) => x.chapter === i).length;
            return <span key={c} className="demo-bar-seg" style={{ flexGrow: steps }}><span className="demo-bar-fill" style={{ width: `${(done / steps) * 100}%` }} /></span>;
          })}
        </span>
      </span>
      {!s.present && <span className="demo-caption-sm">{(s.running ? curStep : step).caption}</span>}
      <button type="button" className="demo-ctl" onClick={s.prev} disabled={s.step <= 1 && !s.running}>이전</button>
      <button type="button" className="demo-ctl" onClick={s.next} disabled={s.step >= STEP_COUNT || s.running}>다음</button>
      <button type="button" className="demo-ctl" onClick={s.reset}>처음부터</button>
      <span className="demo-keys small muted"><span>→ 다음</span><span>Shift+→ 건너뛰기</span><span>{s.auto ? "A 자동 재생 중" : "A 자동 재생"}</span></span>
    </span>
  );
}

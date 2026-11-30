"use client";

// 살아 움직이는 사이다(설계 §3.3). 미리 만든 영상 없이 매 프레임 계산한다.
// 숨쉬기·젤리 출렁임 = 몸 수식의 크기·꽃잎 깊이·회전을 조금씩, 깜빡임 = 불규칙 간격, 시선 = 포인터·입력칸·끌어온 파일,
// 누르기 = 스프링으로 찌그러졌다 튀기. 움직임 줄이기면 PNG, 화면 밖이거나 탭이 숨겨지면 멈춘다.
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import Image from "next/image";
import { BASE_SHAPE, SaidaCharacter, bodyPath, type Look } from "./Character";
import { play } from "@/lib/client/sound";
import { initMachine, step, type Base, type SaidaEvent, type SaidaState } from "@/lib/saida/machine";
import type { Mood } from "@/lib/saida/mood";
import type { SaidaMood } from "@/components/Saida";

// 상태·기분 → 표정 부품
export function lookFor(state: SaidaState, mood: Mood): { png: SaidaMood; look: Partial<Look> & { base: SaidaMood } } {
  switch (state) {
    case "greet":
    case "wake": return { png: "hello", look: { base: "hello" } };
    case "analyzing": return { png: "thinking", look: { base: "default", mouth: "tilde", props: ["soda"] } };
    case "done": return { png: "great", look: { base: "great" } };
    case "alert": return { png: "alert", look: { base: "alert" } };
    case "fail": return { png: "worried", look: { base: "worried" } };
    case "empty":
    case "asleep": return { png: "sleep", look: { base: "sleep" } };
    case "pet": return { png: "great", look: { base: "default", eyes: "happy", mouth: "smile" } };
    case "dizzy": return { png: "worried", look: { base: "default", eyes: "dizzy", mouth: "wavy" } };
    case "talking": return { png: "talking", look: { base: "default", mouth: "open" } };
    case "drowsy": return { png: "sleep", look: { base: "default" } };
    case "idle":
      if (mood === "cheer") return { png: "hello", look: { base: "default", mouth: "smile", right: "thumb" } };
      if (mood === "excited") return { png: "great", look: { base: "great" } };
      if (mood === "welcome") return { png: "hello", look: { base: "hello" } };
      return { png: "default", look: { base: "default" } };
  }
}

const reducer = (m: ReturnType<typeof initMachine>, a: { e: SaidaEvent; now: number }) => step(m, a.e, a.now);

// 움직임 줄이기: 기기 설정(prefers-reduced-motion) 또는 <html data-motion="reduce">(앱 안 설정·점검용)
function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(q.matches || document.documentElement.dataset.motion === "reduce");
    on();
    q.addEventListener("change", on);
    window.addEventListener("saida-motion", on);
    return () => { q.removeEventListener("change", on); window.removeEventListener("saida-motion", on); };
  }, []);
  return reduced;
}

export type LiveSaidaHandle = { send: (e: SaidaEvent) => void };

export function LiveSaida({ size = 200, base = "idle", mood = "calm", pose, analyzing = false, dragging = false, speaking = "", onState, label, interactive = true, className }: {
  size?: number;
  base?: Base;
  mood?: Mood;
  pose?: SaidaMood;           // 정해진 표정(상태 안내 자리). 잠깐 상태(반김·쓰다듬기 등)는 그대로 반응한다
  analyzing?: boolean;
  dragging?: boolean;         // 파일을 끌어오는 중
  speaking?: string;          // 지금 말하는 글(바뀌면 글자 속도에 맞춰 입을 움직임)
  onState?: (s: SaidaState) => void;
  label?: string;             // 누를 때 읽어 줄 이름(버튼일 때)
  interactive?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [m, dispatch] = useReducer(reducer, 0, () => initMachine(0, base));
  const send = useCallback((e: SaidaEvent) => dispatch({ e, now: performance.now() }), []);
  const wrap = useRef<HTMLSpanElement>(null);
  const motion = useRef({ squash: 0, squashV: 0, lift: 0, liftV: 0, gx: 0, gy: 0, tx: 0, ty: 0, blinkAt: 0, blinkStart: -1, speakStart: -1, speakLen: 0, rub: 0, rubAt: 0, down: false, prev: "" });

  useEffect(() => { send({ type: "BASE", base }); }, [base, send]);
  useEffect(() => { send({ type: dragging ? "DRAG_ENTER" : "DRAG_LEAVE" }); }, [dragging, send]);
  useEffect(() => { send({ type: analyzing ? "ANALYZE_START" : "TICK" }); }, [analyzing, send]);
  const wasAnalyzing = useRef(false);
  useEffect(() => {
    if (wasAnalyzing.current && !analyzing && base !== "fail") send({ type: "ANALYZE_DONE" });
    wasAnalyzing.current = analyzing;
  }, [analyzing, base, send]);
  useEffect(() => {
    if (!speaking) return;
    motion.current.speakStart = performance.now();
    motion.current.speakLen = speaking.length;
    send({ type: "SPEAK_START" });
    const t = window.setTimeout(() => send({ type: "SPEAK_END" }), Math.min(6000, 380 + speaking.length * 55));
    return () => window.clearTimeout(t);
  }, [speaking, send]);
  useEffect(() => { onState?.(m.state); }, [m.state, onState]);
  // 잠깐 상태가 끝나는 시각과 졸음은 1초마다 확인(애니메이션 루프와 별개, 탭이 숨겨지면 브라우저가 늦춤)
  useEffect(() => {
    const id = window.setInterval(() => send({ type: "TICK" }), 1000);
    return () => window.clearInterval(id);
  }, [send]);

  // 사용자 움직임: 시선 목표 + 깨우기
  useEffect(() => {
    if (reduced) return;
    const mo = motion.current;
    const aim = (x: number, y: number) => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height * 0.5);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 260);
      mo.tx = (dx / d) * 11 * k;
      mo.ty = (dy / d) * 8 * k;
    };
    let lastAct = 0;
    const act = () => { const n = performance.now(); if (n - lastAct > 800) { lastAct = n; send({ type: "ACTIVITY" }); } };
    const onMove = (e: PointerEvent) => { aim(e.clientX, e.clientY); act(); };
    const onDrag = (e: DragEvent) => { aim(e.clientX, e.clientY); };
    const onFocus = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) { const r = el.getBoundingClientRect(); aim(r.left + Math.min(r.width, 80), r.top + r.height / 2); }
      act();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("dragover", onDrag, { passive: true });
    window.addEventListener("focusin", onFocus);
    window.addEventListener("keydown", act);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("dragover", onDrag);
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("keydown", act);
    };
  }, [reduced, send]);

  // 애니메이션 루프: 보일 때만 돈다
  useEffect(() => {
    if (reduced) return;
    const el = wrap.current;
    if (!el) return;
    let raf = 0, visible = true, last = performance.now();
    const shapes = () => [...el.querySelectorAll<SVGPathElement>(".sc-shape")];
    const q = <T extends Element>(s: string) => el.querySelector<T>(s);
    const mo = motion.current;
    mo.blinkAt = last + 1500 + Math.random() * 2500;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = now / 1000;
      const state = el.dataset.state as SaidaState;
      const asleep = state === "asleep" || state === "empty";
      const calmK = asleep ? 0.55 : state === "analyzing" ? 1.25 : 1;

      // 숨쉬기(3.6초, 잠들면 더 느리게) + 젤리 출렁임(서로 다른 주기라 반복이 단조롭지 않음)
      const br = Math.sin((t * Math.PI * 2) / (asleep ? 5.2 : 3.6));
      const shape = {
        R: BASE_SHAPE.R * (1 + 0.012 * br * calmK),
        depth: BASE_SHAPE.depth + 0.006 * Math.sin(t * 1.7) * calmK + (state === "dizzy" ? 0.02 * Math.sin(t * 9) : 0),
        turn: BASE_SHAPE.turn + 0.05 * Math.sin(t * 0.83) * calmK + (state === "dizzy" ? 0.25 * Math.sin(t * 4) : 0),
        sx: BASE_SHAPE.sx,
      };
      const d = bodyPath(shape);
      for (const p of shapes()) p.setAttribute("d", d);

      // 누르기 스프링: 찌그러짐(squash)과 튀어 오름(lift)
      const k = 170, c = 11;
      mo.squashV += (-k * mo.squash - c * mo.squashV) * dt;
      mo.squash += mo.squashV * dt;
      mo.liftV += (-120 * mo.lift - 9 * mo.liftV) * dt;
      mo.lift += mo.liftV * dt;
      if (state !== mo.prev) {
        if (state === "done") mo.liftV -= 900;           // 완료: 한 번 튀기
        if (state === "greet" || state === "wake") mo.squashV -= 4; // 반김: 살짝 늘어남
        mo.prev = state;
      }
      const s = Math.max(-0.35, Math.min(0.35, mo.squash));
      const sx = 1 + s * 0.6 - 0.006 * br, sy = 1 - s * 0.6 + 0.01 * br;
      const lift = Math.min(0, mo.lift);
      q<SVGGElement>(".sc-root")?.setAttribute("transform", `translate(250 ${430 + lift}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(-250 -430)`);
      const g = q<SVGEllipseElement>(".sc-ground");
      if (g) {
        const air = Math.min(1, -lift / 60);
        g.setAttribute("opacity", (0.06 + 0.16 * air).toFixed(3));
        g.setAttribute("rx", (150 - 30 * air).toFixed(1));
      }

      // 시선: 분석 중엔 눈을 굴리고, 그 밖엔 목표를 부드럽게 따라감
      let tx = mo.tx, ty = mo.ty;
      if (state === "analyzing") { tx = Math.cos(t * 2.4) * 9; ty = Math.sin(t * 2.4) * 6; }
      if (asleep || state === "pet") { tx = 0; ty = 0; }
      mo.gx += (tx - mo.gx) * Math.min(1, dt * 8);
      mo.gy += (ty - mo.gy) * Math.min(1, dt * 8);
      q<SVGGElement>(".sc-face")?.setAttribute("transform", `translate(${mo.gx.toFixed(2)} ${mo.gy.toFixed(2)})`);

      // 깜빡임: 2~6초 불규칙, 가끔 두 번
      let eye = 1;
      if (now >= mo.blinkAt && mo.blinkStart < 0) mo.blinkStart = now;
      if (mo.blinkStart >= 0) {
        const p = (now - mo.blinkStart) / 150;
        eye = p < 1 ? Math.abs(1 - 2 * p) : 1;
        if (p >= 1) { mo.blinkStart = -1; mo.blinkAt = now + (Math.random() < 0.18 ? 180 : 2000 + Math.random() * 4000); }
      }
      if (state === "drowsy") eye = Math.min(eye, 0.4 + 0.1 * Math.sin(t * 0.7));
      q<SVGGElement>(".sc-eyes")?.setAttribute("transform", `translate(0 256) scale(1 ${Math.max(0.08, eye).toFixed(3)}) translate(0 -256)`);

      // 말하기: 글자 속도(55ms)에 맞춰 입을 여닫음
      const mouth = q<SVGGElement>(".sc-mouth");
      if (mouth) {
        if (state === "talking" && mo.speakStart >= 0) {
          const i = Math.floor((now - mo.speakStart) / 55);
          const open = i < mo.speakLen ? 0.35 + 0.65 * Math.abs(Math.sin(i * 1.9 + 0.4)) : 0.2;
          mouth.setAttribute("transform", `translate(0 300) scale(1 ${open.toFixed(3)}) translate(0 -300)`);
        } else mouth.removeAttribute("transform");
      }

      // 분석 중 탄산 기포: 아래에서 위로
      el.querySelectorAll<SVGCircleElement>(".sc-soda circle").forEach((b, i) => {
        const span = 260, speed = 40 + (i % 3) * 18;
        const y = 400 - (((t * speed) + i * 47) % span);
        b.setAttribute("cy", y.toFixed(1));
        b.setAttribute("cx", (Number(b.dataset.x ?? b.getAttribute("cx")) + Math.sin(t * 2 + i) * 4).toFixed(1));
        if (!b.dataset.x) b.dataset.x = b.getAttribute("cx") ?? "0";
      });

      if (visible && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
      else raf = 0;
    };
    const start = () => { if (!raf && visible && document.visibilityState === "visible") { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) start(); else stop(); });
    io.observe(el);
    const onVis = () => (document.visibilityState === "visible" ? start() : stop());
    document.addEventListener("visibilitychange", onVis);
    el.dataset.running = "1";
    start();
    return () => { stop(); io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, [reduced]);

  const posed = pose && ["idle", "empty", "alert", "fail", "drowsy"].includes(m.state);
  const { png, look } = posed ? { png: pose, look: { base: pose } as Partial<Look> & { base: SaidaMood } } : lookFor(m.state, mood);
  const { base: lookBase, ...over } = look;

  if (reduced) {
    // 움직임 줄이기: 기존 PNG로 대체(표정은 상태에 맞춤)
    return (
      <span ref={wrap} className={`live-saida is-static ${className ?? ""}`} data-state={m.state} style={{ width: size, height: size }}>
        <Image src={`/brand/saida-${png}.webp`} width={size} height={size} alt="" />
      </span>
    );
  }

  const press = (e: React.PointerEvent) => {
    if (!interactive) return;
    const mo = motion.current;
    mo.down = true;
    mo.squashV += 9;          // 눌리면 납작해졌다가
    mo.rub = 0;
    mo.rubAt = performance.now();
    send({ type: "PRESS" });
    play("tap");
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const release = () => {
    const mo = motion.current;
    if (!mo.down) return;
    mo.down = false;
    mo.squashV -= 6;
    mo.liftV -= 640;          // 튀어 오른다
  };
  const rub = (e: React.PointerEvent) => {
    const mo = motion.current;
    if (!interactive || !mo.down) return;
    mo.rub += Math.abs(e.movementX) + Math.abs(e.movementY);
    if (mo.rub > 160 && performance.now() - mo.rubAt < 1600) { mo.rub = 0; mo.rubAt = performance.now(); send({ type: "RUB" }); }
  };

  const body = <SaidaCharacter size={size} mood={lookBase} look={over} />;
  return (
    <span ref={wrap} className={`live-saida ${className ?? ""}`} data-state={m.state} style={{ width: size, height: size }}
      onPointerDown={press} onPointerUp={release} onPointerCancel={release} onPointerMove={rub}>
      {label && interactive ? <span className="sr-only">{label}</span> : null}
      {body}
    </span>
  );
}

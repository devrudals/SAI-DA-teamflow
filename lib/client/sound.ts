"use client";

// 짧은 탄산 효과음(설계 §3.5). 소리 파일 없이 Web Audio로 만든다.
// 기본은 꺼짐. 켜도 사용자가 화면을 한 번 누른 뒤에만 소리를 낸다(브라우저 자동 재생 규칙과 같음). 음성 기능은 없다.
export type Sound = "tap" | "done" | "send";

const KEY = "saida.sound";
let ctx: AudioContext | null = null;
let unlocked = false;

export function soundOn(): boolean {
  try { return localStorage.getItem(KEY) === "on"; } catch { return false; }
}

export function setSoundOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* 저장할 수 없으면 이번 화면에서만 */ }
  window.dispatchEvent(new Event("saida-sound"));
}

// 첫 사용자 입력 때 한 번만 소리 장치를 연다
export function armSound() {
  if (typeof window === "undefined" || unlocked) return;
  const open = () => {
    unlocked = true;
    window.removeEventListener("pointerdown", open);
    window.removeEventListener("keydown", open);
  };
  window.addEventListener("pointerdown", open, { once: true });
  window.addEventListener("keydown", open, { once: true });
}

function fizz(ac: AudioContext, at: number, dur: number, gainTo: number) {
  // 거품: 짧은 잡음을 고역 통과시켜 '치익'
  const n = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, n, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (Math.random() < 0.08 ? 1 : 0.25);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const hp = ac.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 3200;
  const g = ac.createGain();
  g.gain.setValueAtTime(gainTo, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(hp).connect(g).connect(ac.destination);
  src.start(at);
}

function pop(ac: AudioContext, at: number, from: number, to: number, dur: number, vol: number) {
  // 기포 '퐁': 짧게 올라가는 사인파
  const o = ac.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(ac.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export function play(s: Sound) {
  if (!unlocked || !soundOn()) return;
  try {
    ctx ??= new AudioContext();
    const ac = ctx;
    if (ac.state === "suspended") void ac.resume();
    const t = ac.currentTime + 0.01;
    if (s === "tap") pop(ac, t, 520, 880, 0.09, 0.12);
    if (s === "done") { pop(ac, t, 600, 1100, 0.1, 0.12); pop(ac, t + 0.09, 760, 1400, 0.1, 0.1); fizz(ac, t + 0.05, 0.35, 0.05); }
    if (s === "send") { fizz(ac, t, 0.45, 0.06); pop(ac, t + 0.12, 500, 1200, 0.14, 0.1); }
  } catch {
    // 소리를 낼 수 없는 환경이면 조용히 넘어간다
  }
}

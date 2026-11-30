// 사이다 상태 기계(설계 §3.3). 화면 없이 테스트할 수 있게 순수 함수로 둔다(시각은 밀리초 숫자로 받음).
// 바탕 상태(base)는 데이터가 정하고(대기·빈 상태·주의·실패), 잠깐 상태(반김·완료·쓰다듬기·어지러움·깨기)는 시간이 지나면 바탕으로 돌아간다.

export type SaidaState =
  | "idle" | "empty" | "alert" | "fail"      // 바탕
  | "analyzing" | "talking"                  // 일이 끝날 때까지
  | "greet" | "done" | "pet" | "dizzy" | "wake" // 잠깐
  | "drowsy" | "asleep";                     // 오래 두면

export type Base = "idle" | "empty" | "alert" | "fail";

export type Machine = {
  base: Base;
  state: SaidaState;
  until: number;          // 잠깐 상태가 끝나는 시각(0 = 없음)
  dragging: boolean;
  analyzing: boolean;
  talking: boolean;
  lastActivity: number;
  presses: number[];      // 최근 누른 시각
};

export type SaidaEvent =
  | { type: "BASE"; base: Base }
  | { type: "DRAG_ENTER" } | { type: "DRAG_LEAVE" }
  | { type: "ANALYZE_START" } | { type: "ANALYZE_DONE" } | { type: "ANALYZE_FAIL" }
  | { type: "SPEAK_START" } | { type: "SPEAK_END" }
  | { type: "PRESS" } | { type: "RUB" }
  | { type: "ACTIVITY" }
  | { type: "TICK" };

export const TIMING = {
  done: 1600,
  pet: 1500,
  dizzy: 2600,
  wake: 1200,
  drowsyAfter: 45_000,
  asleepAfter: 90_000,
  dizzyPresses: 4,      // 이 횟수만큼
  dizzyWindow: 2000,    // 이 시간 안에 누르면 어지러움
};

export function initMachine(now: number, base: Base = "idle"): Machine {
  return { base, state: base, until: 0, dragging: false, analyzing: false, talking: false, lastActivity: now, presses: [] };
}

// 지금 보여 줄 상태: 분석 중 > 끌어오기 > 잠깐 상태 > 말하기 > 졸음 > 바탕
function settle(m: Machine, now: number): Machine {
  if (m.analyzing) return { ...m, state: "analyzing" };
  if (m.dragging) return { ...m, state: "greet" };
  if (m.until > now && ["done", "pet", "dizzy", "wake"].includes(m.state)) return m;
  if (m.talking) return { ...m, state: "talking", until: 0 };
  const idleFor = now - m.lastActivity;
  if (m.base === "idle" && idleFor >= TIMING.asleepAfter) return { ...m, state: "asleep", until: 0 };
  if (m.base === "idle" && idleFor >= TIMING.drowsyAfter) return { ...m, state: "drowsy", until: 0 };
  return { ...m, state: m.base, until: 0 };
}

const brief = (m: Machine, state: SaidaState, ms: number, now: number): Machine => ({ ...m, state, until: now + ms });

export function step(m: Machine, e: SaidaEvent, now: number): Machine {
  switch (e.type) {
    case "BASE":
      return settle({ ...m, base: e.base }, now);
    case "DRAG_ENTER":
      return settle({ ...m, dragging: true, lastActivity: now }, now);
    case "DRAG_LEAVE":
      return settle({ ...m, dragging: false }, now);
    case "ANALYZE_START":
      return settle({ ...m, analyzing: true, dragging: false, lastActivity: now }, now);
    case "ANALYZE_DONE":
      return brief({ ...m, analyzing: false, lastActivity: now }, "done", TIMING.done, now);
    case "ANALYZE_FAIL":
      return settle({ ...m, analyzing: false, base: "fail", lastActivity: now }, now);
    case "SPEAK_START":
      return settle({ ...m, talking: true }, now);
    case "SPEAK_END":
      return settle({ ...m, talking: false }, now);
    case "ACTIVITY": {
      const sleeping = m.state === "asleep" || m.state === "drowsy";
      const next = { ...m, lastActivity: now };
      return sleeping ? brief(next, "wake", TIMING.wake, now) : settle(next, now);
    }
    case "PRESS": {
      const presses = [...m.presses.filter((t) => now - t < TIMING.dizzyWindow), now];
      const next = { ...m, presses, lastActivity: now };
      if (m.state === "asleep" || m.state === "drowsy") return brief(next, "wake", TIMING.wake, now);
      if (presses.length >= TIMING.dizzyPresses) return brief({ ...next, presses: [] }, "dizzy", TIMING.dizzy, now);
      return settle(next, now);
    }
    case "RUB":
      if (m.analyzing) return m;
      return brief({ ...m, lastActivity: now }, "pet", TIMING.pet, now);
    case "TICK":
      return settle(m, now);
  }
}

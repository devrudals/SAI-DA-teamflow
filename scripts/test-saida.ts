// 사이다 상태 기계·기분 규칙 단위 테스트(화면·DB·AI 없음). 사용법: npm run test:saida
import assert from "node:assert/strict";
import { TIMING, initMachine, step, type Machine, type SaidaEvent } from "../lib/saida/machine.ts";
import { WELCOME_AFTER_DAYS, moodFor, type MoodInput } from "../lib/saida/mood.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const run = (m: Machine, list: [SaidaEvent, number][]) => list.reduce((acc, [e, now]) => step(acc, e, now), m);

t("대기 → 파일 끌어오기면 반김, 떠나면 대기", () => {
  let m = initMachine(0);
  m = step(m, { type: "DRAG_ENTER" }, 10);
  assert.equal(m.state, "greet");
  m = step(m, { type: "DRAG_LEAVE" }, 20);
  assert.equal(m.state, "idle");
});

t("분석 중이 가장 먼저(끌어오기·쓰다듬기보다), 끝나면 완료 후 대기", () => {
  let m = run(initMachine(0), [[{ type: "ANALYZE_START" }, 0], [{ type: "DRAG_ENTER" }, 10], [{ type: "RUB" }, 20]]);
  assert.equal(m.state, "analyzing");
  m = run(m, [[{ type: "DRAG_LEAVE" }, 30], [{ type: "ANALYZE_DONE" }, 40]]);
  assert.equal(m.state, "done");
  m = step(m, { type: "TICK" }, 40 + TIMING.done + 1);
  assert.equal(m.state, "idle");
});

t("분석 실패면 걱정(바탕이 실패로), 바탕이 다시 대기로 바뀌면 대기", () => {
  let m = run(initMachine(0), [[{ type: "ANALYZE_START" }, 0], [{ type: "ANALYZE_FAIL" }, 5]]);
  assert.equal(m.state, "fail");
  m = step(m, { type: "BASE", base: "idle" }, 10);
  assert.equal(m.state, "idle");
});

t("주의·빈 상태는 바탕으로 유지", () => {
  assert.equal(step(initMachine(0), { type: "BASE", base: "alert" }, 1).state, "alert");
  assert.equal(step(initMachine(0), { type: "BASE", base: "empty" }, 1).state, "empty");
});

t("한 번 누르면 상태는 그대로(몸만 튐), 2초 안에 4번이면 어지러움, 시간이 지나면 대기", () => {
  let m = step(initMachine(0), { type: "PRESS" }, 100);
  assert.equal(m.state, "idle");
  m = run(m, [[{ type: "PRESS" }, 400], [{ type: "PRESS" }, 700], [{ type: "PRESS" }, 1000]]);
  assert.equal(m.state, "dizzy");
  m = step(m, { type: "TICK" }, 1000 + TIMING.dizzy + 1);
  assert.equal(m.state, "idle");
});

t("천천히 4번 누르면 어지럽지 않음", () => {
  const m = run(initMachine(0), [[{ type: "PRESS" }, 0], [{ type: "PRESS" }, 900], [{ type: "PRESS" }, 2100], [{ type: "PRESS" }, 3300]]);
  assert.equal(m.state, "idle");
});

t("문지르면 좋아함(분석 중에는 무시)", () => {
  assert.equal(step(initMachine(0), { type: "RUB" }, 5).state, "pet");
});

t("오래 두면 졸다가 잠들고, 움직이면 깨어 반김 → 대기", () => {
  let m = initMachine(0);
  m = step(m, { type: "TICK" }, TIMING.drowsyAfter + 1);
  assert.equal(m.state, "drowsy");
  m = step(m, { type: "TICK" }, TIMING.asleepAfter + 1);
  assert.equal(m.state, "asleep");
  m = step(m, { type: "ACTIVITY" }, TIMING.asleepAfter + 2);
  assert.equal(m.state, "wake");
  m = step(m, { type: "TICK" }, TIMING.asleepAfter + 2 + TIMING.wake + 1);
  assert.equal(m.state, "idle");
});

t("빈 상태·주의에서는 졸지 않음(바탕 그대로)", () => {
  const m = step(initMachine(0, "alert"), { type: "TICK" }, TIMING.asleepAfter + 1);
  assert.equal(m.state, "alert");
});

t("말하는 동안 말하기, 끝나면 대기", () => {
  let m = step(initMachine(0), { type: "SPEAK_START" }, 1);
  assert.equal(m.state, "talking");
  m = step(m, { type: "SPEAK_END" }, 2);
  assert.equal(m.state, "idle");
});

// ── 기분 규칙(실제 데이터로만) ──
const at = (iso: string) => new Date(iso);
const base: MoodInput = { now: at("2026-12-01T05:00:00Z"), myDueToday: 0, teamTasks: 3, teamOpenTasks: 2, lastSeenAt: "2026-11-30T05:00:00Z" }; // 서울 14시

t("기분: 오늘 마감인 내 업무가 있으면 응원(밤늦게여도 응원이 먼저)", () => {
  assert.equal(moodFor({ ...base, myDueToday: 1 }), "cheer");
  assert.equal(moodFor({ ...base, myDueToday: 1, now: at("2026-12-01T15:30:00Z") }), "cheer"); // 서울 0시 30분
});

t("기분: 팀 업무가 모두 해결되면 신남(업무가 하나도 없으면 아님)", () => {
  assert.equal(moodFor({ ...base, teamOpenTasks: 0 }), "excited");
  assert.equal(moodFor({ ...base, teamTasks: 0, teamOpenTasks: 0 }), "calm");
});

t(`기분: 마지막 방문이 ${WELCOME_AFTER_DAYS}일 이상 전이면 반가움, 첫 방문(null)은 아님`, () => {
  assert.equal(moodFor({ ...base, lastSeenAt: "2026-11-20T05:00:00Z" }), "welcome");
  assert.equal(moodFor({ ...base, lastSeenAt: "2026-11-25T05:00:01Z" }), "calm");
  assert.equal(moodFor({ ...base, lastSeenAt: null }), "calm");
});

t("기분: 서울 23시~새벽 5시는 졸림, 5시부터는 아님", () => {
  assert.equal(moodFor({ ...base, now: at("2026-12-01T14:00:00Z") }), "sleepy"); // 23시
  assert.equal(moodFor({ ...base, now: at("2026-12-01T19:59:00Z") }), "sleepy"); // 4시 59분
  assert.equal(moodFor({ ...base, now: at("2026-12-01T20:00:00Z") }), "calm");   // 5시
});

t("기분: 탓하는 기분(슬픔·화남)은 규칙에 없음", () => {
  const all = new Set<string>();
  for (const due of [0, 1]) for (const open of [0, 2]) for (const h of [0, 3, 14, 23]) for (const seen of [null, "2026-11-01T00:00:00Z"])
    all.add(moodFor({ now: at(`2026-12-01T${String((h + 15) % 24).padStart(2, "0")}:00:00Z`), myDueToday: due, teamTasks: 3, teamOpenTasks: open, lastSeenAt: seen }));
  for (const m of all) assert.ok(["cheer", "excited", "welcome", "sleepy", "calm"].includes(m));
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

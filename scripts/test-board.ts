// 14- 리디자인 R1: 팀 현황 계산 함수·사이다 고정 문장 단위 테스트(DB·AI 없음). 사용법: npm run test:board
import assert from "node:assert/strict";
import { groupByTopic, isAiSummary, topicResolved, weekTodo, type BoardDecision, type BoardTask, type Topic } from "../lib/model/board.ts";
import { briefLine, myOpenTasks, weekReply, type MyNudge } from "../lib/saida/brief.ts";
import { DEMO_BOARD, DEMO_ME_ID, DEMO_NUDGES, DEMO_TODAY } from "../lib/demo/board.ts";
import { buildMetro, stationText, stressBoard } from "../lib/model/metro.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const prov = { origin: "ai" as const, uploadId: "u1", editedBy: null, editedAt: null };
const me = { userId: "me", name: "나" };
const task = (id: string, o: Partial<BoardTask> = {}): BoardTask => ({ ...prov, id, topicId: "p1", title: id, assignee: me, assignedBy: null, due: null, dueComputed: false, status: "planned", evidence: [], doneEvidence: [], createdAt: "2026-11-01", ...o });
const dec = (id: string, kind: BoardDecision["kind"], topicId = "p1"): BoardDecision => ({ ...prov, id, topicId, content: id, kind, evidence: [], createdAt: "2026-11-01" });
const topic = (id: string): Topic => ({ ...prov, id, title: id, discussion: "", evidence: [], createdAt: "2026-11-01" });
const today = "2026-11-28";
const nudge = (kind: string): MyNudge => ({ id: kind + Math.random(), kind, topic: "주제", body: "", createdAt: today });

t("AI 정리 표시: 사람이 고치면 사라짐", () => {
  assert.equal(isAiSummary(prov), true);
  assert.equal(isAiSummary({ ...prov, editedBy: me, editedAt: today }), false);
  assert.equal(isAiSummary({ ...prov, origin: "human" }), false);
});

t("이번 주 할 일: 7일 안 마감·지난 마감·확인 필요, 끝난 일·먼 마감 제외, 마감 순", () => {
  const list = weekTodo([
    task("먼", { due: "2026-12-20" }),
    task("오늘", { due: today }),
    task("지남", { due: "2026-11-26" }),
    task("끝", { due: today, status: "done" }),
    task("확인", { status: "needs_check" }),
    task("담당없음", { assignee: null, due: "2026-12-30" }),
    task("6일", { due: "2026-12-04" }),
  ], today);
  assert.deepEqual(list.map((x) => x.title), ["지남", "오늘", "6일", "담당없음", "확인"]);
});

t("주제 해결됨: 쟁점 없고 업무 모두 끝나야 함", () => {
  assert.equal(topicResolved("p1", [task("a", { status: "done" })], [dec("d", "decided")]), true);
  assert.equal(topicResolved("p1", [task("a", { status: "done" }), task("b")], []), false);
  assert.equal(topicResolved("p1", [task("a", { status: "done" })], [dec("d", "undecided")]), false);
  assert.equal(topicResolved("p1", [], []), false, "딸린 항목이 없으면 해결됨 아님");
});

t("주제별 묶기: 해결된 주제는 아래로, 주제 없는 항목은 맨 끝", () => {
  const g = groupByTopic({
    topics: [topic("p1"), topic("p2")],
    tasks: [task("a", { status: "done" }), task("b", { topicId: "p2" }), task("c", { topicId: null })],
    decisions: [dec("d", "decided")],
  });
  assert.deepEqual(g.map((x) => x.topic?.id ?? null), ["p2", "p1", null]);
  assert.equal(g[1].resolved, true);
  assert.deepEqual(g[2].tasks.map((x) => x.id), ["c"]);
});

t("첫 말풍선: 데이터에 있는 숫자만 쓴다", () => {
  assert.equal(briefLine([task("a", { due: today })], [nudge("opinion_request")], today), "오늘 마감 1개, 의견을 기다리는 논의가 1개 있어요.");
  assert.equal(briefLine([task("a", { due: "2026-11-30" }), task("b", { due: "2026-12-01" })], [], today), "이번 주 마감 2개 있어요.");
  assert.equal(briefLine([task("a", { due: "2026-11-27" })], [], today), "마감이 지난 일 1개 있어요.");
  assert.equal(briefLine([], [nudge("deadline_reminder")], today), "지금 맡은 일은 없어요. 무엇을 도와드릴까요?");
  assert.equal(briefLine([task("a", { due: "2026-12-25" })], [], today), "오늘 급한 마감은 없어요. 무엇을 도와드릴까요?");
});

t("이번 주 내 할 일 답: 내 것만, 마감 순, 그 뒤 마감 수", () => {
  const mine = myOpenTasks([task("a", { due: "2026-11-30" }), task("남의", { assignee: { userId: "x", name: "x" }, due: today }), task("끝", { status: "done", due: today }), task("미정"), task("먼", { due: "2026-12-25" })], "me");
  const r = weekReply(mine, today);
  assert.deepEqual(r.rows.map((x) => `${x.label} ${x.title}`), ["D-2 a", "마감 미정 미정"]);
  assert.equal(r.text, "이번 주 내 할 일은 2개예요. 그 뒤 마감인 일도 1개 있어요.");
  assert.equal(weekReply([], today).text, "이번 주에 마감인 내 일은 없어요.");
});

t("예시 데이터는 새 타입 규칙을 지킨다(근거 1개 이상, 해결됨은 완료 근거 필요, 확인 필요는 5개 이하만 대화로)", () => {
  for (const x of [...DEMO_BOARD.tasks, ...DEMO_BOARD.decisions, ...DEMO_BOARD.topics]) assert.ok(x.origin === "human" || x.evidence.length >= 1, `${x.id} 근거 없음`);
  for (const x of DEMO_BOARD.tasks) if (x.status === "done" && x.origin === "ai") assert.ok(x.doneEvidence.length >= 1, `${x.id} 완료 근거 없음`);
  assert.ok(DEMO_BOARD.clarifications.filter((c) => c.askInChat).length <= 5);
  const ids = new Set(DEMO_BOARD.topics.map((p) => p.id));
  for (const x of [...DEMO_BOARD.tasks, ...DEMO_BOARD.decisions]) assert.ok(x.topicId === null || ids.has(x.topicId), `${x.id} 없는 주제`);
  assert.match(briefLine(myOpenTasks(DEMO_BOARD.tasks, DEMO_ME_ID), DEMO_NUDGES, DEMO_TODAY), /있어요/);
});

t("노선도: 예시 데이터 — 역 종류·시간순·해결된 주제는 아래·바뀐 결정 연결", () => {
  const m = buildMetro(DEMO_BOARD, DEMO_TODAY);
  const kinds = new Set(m.lines.flatMap((l) => l.stations.map((s) => s.kind)));
  for (const k of ["discussion", "issue", "decision", "changed", "task", "done"]) assert.ok(kinds.has(k as never), k);
  for (const l of m.lines) assert.deepEqual(l.stations.map((s) => s.at), [...l.stations.map((s) => s.at)].sort());
  assert.equal(m.lines.at(-1)?.resolved, true);
  assert.deepEqual(m.links, [{ from: "d:D-02", to: "d:D-05" }]);
  assert.ok(m.days.includes(DEMO_TODAY));
});
t("노선도: 글로 읽기(할 일은 담당·마감, 담당 없으면 '확인 필요')", () => {
  const m = buildMetro(DEMO_BOARD, DEMO_TODAY);
  const all = m.lines.flatMap((l) => l.stations);
  assert.match(stationText(all.find((s) => s.ref.id === "TK-01")!, DEMO_TODAY), /할 일: 설문조사 문항 초안 작성, 담당 김하늘, 마감 11월 30일\(D-2\)/);
  assert.match(stationText(all.find((s) => s.ref.id === "TK-05")!, DEMO_TODAY), /담당 확인 필요/);
});
t("노선도: 주제 10개·역 50개도 줄 10개·역 50개로 만들어짐", () => {
  const m = buildMetro(stressBoard(10, 50), "2026-11-20");
  assert.equal(m.lines.length, 10);
  assert.equal(m.stationCount, 50);
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

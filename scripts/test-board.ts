// 14- 리디자인 R1: 팀 현황 계산 함수·사이다 고정 문장 단위 테스트(DB·AI 없음). 사용법: npm run test:board
import assert from "node:assert/strict";
import { groupByTopic, isAiSummary, topicResolved, weekTodo, type BoardDecision, type BoardTask, type Topic } from "../lib/model/board.ts";
import { briefLine, myOpenTasks, weekReply, type MyNudge } from "../lib/saida/brief.ts";
import { DEMO_BOARD, DEMO_ME_ID, DEMO_NUDGES, DEMO_TODAY } from "../lib/demo/board.ts";
import { buildMetro, stationText, stressBoard } from "../lib/model/metro.ts";
import { DEMO_BOARD_BEFORE, DEMO_LETTER, DEMO_REVIEW_ITEMS, DEMO_START, LAST_SCENE, SCENES, demoBoard } from "../lib/demo/scenario.ts";
import { AUTO_DWELL_MS, CHAPTERS, FLOW_START, SCENE_TO_STEP, STEPS, STEP_COUNT, flowAt, stepForFx } from "../lib/demo/steps.ts";
import { attachResources, changedStations, extractResources, initial, meetingAgenda, peopleView, periodView } from "../lib/model/team-view.ts";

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

t("대화 속 자료: 링크·파일 이름만 뽑고 카톡 파일 줄 머리·문장 부호는 뺀다", () => {
  const r = extractResources([
    { id: "a", sentAt: "2026-11-27T10:00:00Z", sender: "도윤", text: "여기요 https://docs.example.com/x?y=1, 확인해 주세요" },
    { id: "b", sentAt: "2026-11-27T11:00:00Z", sender: "서준", text: "파일: 2MB 회의록 최종.pdf" },
    { id: "c", sentAt: "2026-11-27T12:00:00Z", sender: "유나", text: "발표_v2.pptx 올렸어요. 오후 3.5시간 회의" },
    { id: "d", sentAt: "2026-11-27T13:00:00Z", sender: "민재", text: "점수는 3.5점이에요" },
  ]);
  assert.deepEqual(r.map((x) => [x.kind, x.label]), [["file", "발표_v2.pptx"], ["file", "회의록 최종.pdf"], ["link", "docs.example.com/x"]]);
  assert.equal(r.find((x) => x.kind === "link")!.url, "https://docs.example.com/x?y=1");
});
t("자료 붙이기: 근거 메시지면 그 역, 아니면 30분 안 가장 가까운 역, 그 밖은 주제 없이", () => {
  const ev = (id: string, at: string) => ({ messageId: id, sentAt: at, sender: "s", text: "t" });
  const m = buildMetro({ topics: [topic("p1")], tasks: [task("a", { evidence: [ev("m1", "2026-11-27T10:00:00Z")] })], decisions: [] }, today);
  const res = (id: string, mid: string, at: string) => ({ id, kind: "link" as const, label: id, url: null, messageId: mid, sentAt: at, sender: "s" });
  const a = attachResources(m, [res("r1", "m1", "2026-11-27T10:00:00Z"), res("r2", "x", "2026-11-27T10:20:00Z"), res("r3", "y", "2026-11-27T12:00:00Z")]);
  assert.deepEqual(a.byStation.get("t:a")!.map((x) => [x.r.id, x.near]), [["r1", false], ["r2", true]]);
  assert.deepEqual(a.loose.map((x) => x.id), ["r3"]);
});
t("바뀐 곳 강조: change_log 키 → 역 ID·줄", () => {
  const m = buildMetro(DEMO_BOARD, DEMO_TODAY);
  const c = changedStations(m, ["decision:D-05", "task:TK-04", "topic_note:NT-p2", "task:없는것"]);
  assert.deepEqual([...c.stations].sort(), ["d:D-05", "n:NT-p2", "t:TK-04"]);
  assert.equal(c.lines.size, 2);
});
t("기간 막대: 정보 없음·진행 중·시작 전·종료 후", () => {
  assert.equal(periodView({ start: null, end: "2026-12-12" }, today).known, false);
  const p = periodView({ start: "2026-11-02", end: "2026-12-12" }, today);
  assert.ok(p.known && p.state === "during" && p.left === 14 && Math.round(p.pct) === 65);
  const b = periodView({ start: "2026-12-01", end: "2026-12-12" }, today);
  assert.ok(b.known && b.state === "before" && b.pct === 0);
  const e = periodView({ start: "2026-11-01", end: "2026-11-20" }, today);
  assert.ok(e.known && e.state === "after" && e.pct === 100);
});
t("이니셜: 세 글자 한글 이름은 이름 첫 글자", () => {
  assert.equal(initial("김하늘"), "하");
  assert.equal(initial("민재"), "민");
  assert.equal(initial("alex"), "A");
  assert.equal(initial(null), "?");
});
t("사람별 보기: 맡은 일·상태 개수만(대화량·접속 정보 없음), 팀 참여 순서, 담당 없음은 따로", () => {
  const rows = peopleView(DEMO_BOARD);
  assert.deepEqual(rows.map((r) => r.name), ["김하늘", "박서준", "이도윤", "최유나", "정민재", "담당 확인 필요"]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["counts", "isMe", "name", "record", "tasks", "userId"]);
  assert.deepEqual(rows[0].counts, { planned: 1, in_progress: 1, done: 0, needs_check: 0 });
  assert.equal(rows.at(-1)!.tasks[0].title, "중간 보고서 참고문헌 정리");
});
t("참여 기록(P10): 행동만(담당·끝남·제출 정시/지각), 결정 확인은 내 줄에만, 대화량·점수 칸 없음, 기록 없으면 '적음'", () => {
  const me = DEMO_BOARD.members.find((m) => m.isMe)!;
  const other = DEMO_BOARD.members.find((m) => !m.isMe && !DEMO_BOARD.tasks.some((t) => t.assignee?.userId === m.userId))
    ?? DEMO_BOARD.members.find((m) => !m.isMe)!;
  const b = { ...DEMO_BOARD, participation: { [me.userId]: { onTime: 2, late: 1 } }, myAcks: 3 };
  const rows = peopleView(b);
  const mine = rows.find((r) => r.isMe)!.record!;
  assert.deepEqual(Object.keys(mine).sort(), ["acks", "done", "few", "late", "onTime", "tasks"]);
  assert.equal(mine.onTime, 2);
  assert.equal(mine.late, 1);
  assert.equal(mine.acks, 3);
  assert.equal(mine.tasks, DEMO_BOARD.tasks.filter((t) => t.assignee?.userId === me.userId).length);
  assert.ok(rows.filter((r) => !r.isMe && r.record).every((r) => r.record!.acks === null), "다른 팀원 줄에는 결정 확인 수 없음");
  const blank = peopleView({ members: [{ ...other, isMe: false }], tasks: [], participation: {}, myAcks: 5 });
  assert.equal(blank[0].record!.few, true);
});
t("회의 안건: 쟁점·확인 필요·3일 안 마감만, 없는 항목은 만들지 않음", () => {
  const a = meetingAgenda(DEMO_BOARD, DEMO_TODAY);
  assert.ok(a.text.includes("설문 배포 채널") && a.text.includes("발표자 (1명 또는 2명)"));
  assert.ok(a.text.includes("중간 보고서 참고문헌 정리: 담당자 확인") && a.text.includes("프로토타입 화면 시안: 마감 확인"));
  assert.ok(a.text.includes("경쟁 서비스 조사 정리: 11/29 D-1") && a.text.includes("인터뷰 대상자 섭외: 12/1 D-3"));
  assert.ok(!a.text.includes("발표 자료 3~5장"), "5일 뒤 마감은 넣지 않음");
  assert.equal(a.count, 7);
  const empty = meetingAgenda({ teamName: "팀", topics: [], tasks: [], decisions: [], clarifications: [] }, today);
  assert.equal(empty.count, 0);
  assert.ok(empty.text.includes("없어요"));
});

t("/demo 시연: 장면 8개(0~7), 건네기 전엔 예전 항목만, 반영 대기(주제만) → 비교·승인 → 결과물 제출(진행 상태 분리) → 결정 확인", () => {
  assert.equal(SCENES.length, 8);
  assert.equal(LAST_SCENE, 7);
  assert.equal(DEMO_REVIEW_ITEMS.length, 2);
  assert.ok(DEMO_BOARD_BEFORE.tasks.length < DEMO_BOARD.tasks.length && DEMO_BOARD_BEFORE.clarifications.length === 0);
  const s0 = demoBoard({ ...DEMO_START, scene: 0 });
  assert.equal(s0, DEMO_BOARD_BEFORE);

  const s2 = demoBoard({ ...DEMO_START, scene: 2 });
  assert.equal(s2.topics.length, DEMO_BOARD.topics.length, "장면 2에서 주제·논의 흐름은 바로 반영");
  assert.equal(s2.tasks.length, DEMO_BOARD_BEFORE.tasks.length, "승인 전 새 업무는 팀 현황에 없음");
  assert.equal(s2.decisions.length, DEMO_BOARD_BEFORE.decisions.length, "승인 전 새 결정은 팀 현황에 없음");
  assert.equal(s2.pending, 2);
  assert.ok(s2.changed!.includes("topic:P-present") && !s2.changed!.includes("task:TK-01"));

  const s3 = demoBoard({
    ...DEMO_START,
    scene: 3,
    reviews: {
      "DX-1": { action: "approve", mode: "merge", fields: ["due", "requirements"] },
      "DX-2": { action: "approve", mode: "new" },
    },
  });
  const tk01 = s3.tasks.find((x) => x.id === "TK-01")!;
  assert.equal(tk01.due, "2026-12-01");
  assert.equal(tk01.title, "설문조사 문항 초안 작성", "제목 칸 미선택 시 기존 제목 유지");
  assert.equal(tk01.approvedBy?.name, "김하늘");
  assert.ok(s3.tasks.some((x) => x.id === "TK-02"));
  assert.equal(s3.pending, 0);

  const s4 = demoBoard({ ...DEMO_START, scene: 4, submitted: true, markedDone: false });
  const subTk01 = s4.tasks.find((x) => x.id === "TK-01")!;
  assert.equal(subTk01.submission?.state, "submitted");
  assert.equal(subTk01.status, "in_progress", "링크 제출 후에도 진행 상태는 그대로");
  assert.equal(s4.tasks.find((x) => x.id === "TK-03")!.submission?.state, "late_submitted");

  const s5 = demoBoard({ ...DEMO_START, scene: 5, submitted: true, markedDone: true, acked: true });
  assert.equal(s5.tasks.find((x) => x.id === "TK-01")!.status, "done");
  assert.deepEqual(s5.acks!["D-05"], { total: 5, acked: 4, mine: true });
  assert.equal(DEMO_BOARD.acks!["D-05"].acked, 3, "원본 예시 데이터는 바뀌지 않음");
  assert.ok(DEMO_LETTER.softened!.includes("내일까지") && !DEMO_LETTER.risk.flagged);
});

// ── P13 따라 보는 시연: 단계 목록 ──
t("시연 단계: 20단계·7장 순서대로, 단계마다 자막·대표 대상, /tour 장면 번호는 그 장의 첫 단계", () => {
  assert.equal(STEP_COUNT, 20);
  assert.deepEqual([...new Set(STEPS.map((x) => x.chapter))], [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(CHAPTERS.length, 7);
  assert.ok(STEPS.every((x) => x.caption.length > 5 && x.acts.length > 0 && (x.action === "wait" || x.target)));
  assert.equal(new Set(STEPS.map((x) => x.id)).size, 20);
  for (const n of Object.values(SCENE_TO_STEP)) assert.ok(n >= 1 && n <= 20);
  assert.equal(STEPS[SCENE_TO_STEP[3] - 1].id, "compare");
  assert.ok(AUTO_DWELL_MS < 210_000, `자동 재생 대기 ${AUTO_DWELL_MS}ms`);
});
t("시연 상태는 1~n단계를 적용한 결과: 다시 계산해도 같고, 앞 단계 + 그 단계 행동 전부 = 다음 단계", () => {
  for (let n = 1; n <= STEP_COUNT; n++) {
    assert.equal(JSON.stringify(flowAt(n)), JSON.stringify(flowAt(n)));
    if (n < STEP_COUNT) assert.equal(JSON.stringify(flowAt(n, STEPS[n].acts.length)), JSON.stringify(flowAt(n + 1)));
  }
  assert.deepEqual(flowAt(0), FLOW_START);
});
t("시연 흐름: 승인 전에는 반영 안 됨 → 끝나면 제출·끝남·결정 확인·편지 전달·끝 카드, 화면 이동", () => {
  assert.deepEqual(flowAt(6).reviews, {});
  assert.equal(flowAt(7).reviews["DX-1"]?.action, "approve");
  assert.deepEqual(flowAt(7).reviews["DX-1"]?.fields, ["due", "requirements"]); // 제목은 기본으로 바꾸지 않음
  assert.equal(flowAt(9).station, "t:TK-01");
  assert.equal(flowAt(10).submitted && !flowAt(10).markedDone, true); // 제출해도 끝남은 자동이 아님
  const end = flowAt(20);
  assert.ok(end.submitted && end.markedDone && end.acked && end.asked && end.letter.sent && end.done);
  assert.deepEqual(STEPS.map((_, i) => flowAt(i + 1).page), ["home", "home", "home", "team", "home", "home", "home", "home", "team", "team", "home", "home", "home", "home", "home", "home", "home", "letters", "team", "home"]);
  assert.equal(flowAt(19).teamView, "people");
});
t("마우스로 시연 버튼을 누르면 다음 단계가 그 동작일 때만 넘어감", () => {
  assert.equal(stepForFx("review", 6), 7);
  assert.equal(stepForFx("review", 3), null);
  assert.equal(stepForFx("send", 16), 17);
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

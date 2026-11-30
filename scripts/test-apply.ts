// 자동 반영 계획 단위 테스트(DB·AI 없음): '해결됨' 반례(조건 B), 확인 필요 5개 상한(조건 D), 정한 사람·개인 요청, 주제 묶기.
// 사용법: npm run test:apply
import assert from "node:assert/strict";
import { MAX_CHAT_QUESTIONS, isCompletion, planApply, verifyDone, type ApplyCtx, type MsgInfo } from "../lib/analysis/apply.ts";
import type { Candidate } from "../lib/analysis/extract.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);

const HANEUL = "u-haneul", SEOJUN = "u-seojun";
const msgs = new Map<string, MsgInfo>([
  ["m-done", { senderMemberId: HANEUL, content: "설문 문항 초안 제출했어요!", sentAt: "2026-11-28T10:00:00+09:00" }],
  ["m-notyet", { senderMemberId: HANEUL, content: "아직 못 했어요 ㅠㅠ", sentAt: "2026-11-28T10:01:00+09:00" }],
  ["m-ask", { senderMemberId: SEOJUN, content: "하늘님 설문 다 했나요?", sentAt: "2026-11-28T10:02:00+09:00" }],
  ["m-will", { senderMemberId: HANEUL, content: "내일까지 할게요", sentAt: "2026-11-28T10:03:00+09:00" }],
  ["m-heard", { senderMemberId: SEOJUN, content: "하늘님이 설문 끝냈대요", sentAt: "2026-11-28T10:04:00+09:00" }],
  ["m-otherlink", { senderMemberId: HANEUL, content: "https://docs.example.com/경쟁서비스조사", sentAt: "2026-11-28T10:05:00+09:00" }],
  ["m-ownlink", { senderMemberId: HANEUL, content: "설문 초안 링크 https://docs.example.com/설문초안", sentAt: "2026-11-28T10:06:00+09:00" }],
  ["m-assign", { senderMemberId: SEOJUN, content: "하늘님이 설문 문항 맡아 주세요", sentAt: "2026-11-27T09:00:00+09:00" }],
  ["m-self", { senderMemberId: HANEUL, content: "제가 발표 자료 할게요", sentAt: "2026-11-27T09:01:00+09:00" }],
]);
let n = 0;
const ctx = (o: Partial<ApplyCtx> = {}): ApplyCtx => ({ teamId: "T", uploadId: "U", messages: msgs, existingTasks: new Map(), askedSoFar: 0, newId: () => `id${++n}`, ...o });
const task = (o: Record<string, unknown>, ev = ["m-assign"], topicRef: string | null = null): Candidate => ({
  kind: "task", evidenceMessageIds: ev, topicRef,
  content: { title: "설문 문항 초안", assigneeName: "하늘", assigneeUserId: HANEUL, due: "2026-11-30", dueComputed: false, status: "planned", doneEvidenceIds: [], ...o },
});
const doneWith = (ev: string) => planApply([task({ status: "done", doneEvidenceIds: [ev] }, ["m-assign", ev])], ctx());

t("해결됨: 담당자 본인의 분명한 완료 발언이면 인정", () => {
  const p = doneWith("m-done");
  assert.equal(p.tasks[0].status, "done");
  assert.deepEqual(p.tasks[0].doneEvidence, ["m-done"]);
  assert.equal(p.summary.resolved, 1);
});
t("해결됨 반례: '아직 못 했어요' → 확인 필요", () => { const p = doneWith("m-notyet"); assert.equal(p.tasks[0].status, "needs_check"); assert.ok(p.clarifications.some((c) => c.field === "done" && c.reason === "vague_done")); });
t("해결됨 반례: '다 했나요?'(질문, 다른 사람) → 확인 필요", () => assert.equal(doneWith("m-ask").tasks[0].status, "needs_check"));
t("해결됨 반례: '내일까지 할게요'(앞으로) → 확인 필요", () => assert.equal(doneWith("m-will").tasks[0].status, "needs_check"));
t("해결됨 반례: 담당자 아닌 사람의 '끝냈대요' → 확인 필요", () => assert.equal(doneWith("m-heard").tasks[0].status, "needs_check"));
t("해결됨 반례: 다른 업무의 링크만 → 확인 필요", () => assert.equal(doneWith("m-otherlink").tasks[0].status, "needs_check"));
t("해결됨: 담당자가 그 업무의 결과물 링크를 공유하면 인정", () => assert.equal(doneWith("m-ownlink").tasks[0].status, "done"));
t("완료 문장 판별 함수", () => {
  assert.ok(isCompletion("최종본 올렸어요", "x"));
  assert.ok(!isCompletion("올렸어요?", "x"));
  assert.ok(!isCompletion("제출했대요", "x"));
  assert.deepEqual(verifyDone(["m-done"], null, "설문", msgs), []);
});

t("정한 사람: 대화에서 다른 팀원이 맡기면 assigned_by·개인 요청(assignment)", () => {
  const p = planApply([task({})], ctx());
  assert.equal(p.tasks[0].assignedBy, SEOJUN);
  assert.equal(p.tasks[0].assignedVia, "chat");
  assert.equal(p.nudges.length, 1);
  assert.equal(p.nudges[0].recipient, HANEUL);
  assert.equal(p.nudges[0].kind, "assignment");
});
t("정한 사람: 본인이 '제가 할게요'면 self, 개인 요청 없음", () => {
  const p = planApply([task({ title: "발표 자료" }, ["m-self"])], ctx());
  assert.equal(p.tasks[0].assignedVia, "self");
  assert.equal(p.nudges.length, 0);
});

t("확인 필요: 담당자·마감 없음 → 확인 필요 2개, 상태도 확인 필요", () => {
  const p = planApply([task({ assigneeUserId: null, assigneeNote: "담당자 확인 필요", due: null })], ctx());
  assert.equal(p.tasks[0].status, "needs_check");
  assert.deepEqual(p.clarifications.map((c) => [c.field, c.reason]), [["assignee", "missing"], ["due", "missing"]]);
});
t("확인 필요: 팀원과 연결 안 된 이름 → unknown_name", () => {
  const p = planApply([task({ assigneeUserId: null, assigneeNote: "팀원과 연결 안 된 이름 — 확인 필요" })], ctx());
  assert.equal(p.clarifications[0].reason, "unknown_name");
});
t(`확인 필요: 업로드 1건당 ${MAX_CHAT_QUESTIONS}개까지만 대화에서 묻고 나머지는 목록에만`, () => {
  const many = Array.from({ length: 4 }, (_, i) => task({ title: `업무${i}`, assigneeUserId: null, due: null }));
  const p = planApply(many, ctx());
  assert.equal(p.clarifications.length, 8);
  assert.equal(p.clarifications.filter((c) => c.askInChat).length, MAX_CHAT_QUESTIONS);
  const p2 = planApply([task({ assigneeUserId: null })], ctx({ askedSoFar: 5 }));
  assert.equal(p2.clarifications.filter((c) => c.askInChat).length, 0);
});

t("주제: 새 주제 한 번만 만들고 같은 주제 항목을 묶음, 기존 주제는 새로 안 만듦", () => {
  const p = planApply([
    { kind: "topic", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { summary: "설문 방법 논의", title: "설문", ref: "new:s1:k1" } },
    { kind: "decision", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { content: "학과 단톡방에 배포" } },
    task({}, ["m-assign"], "new:s1:k1"),
    { kind: "issue", evidenceMessageIds: ["m-assign"], topicRef: "existing:P-OLD", content: { summary: "배포 시기" } },
  ], ctx());
  assert.equal(p.topics.length, 1);
  const tid = p.topics[0].id;
  assert.equal(p.decisions[0].topicId, tid);
  assert.equal(p.tasks[0].topicId, tid);
  assert.equal(p.decisions[1].topicId, "P-OLD");
  assert.equal(p.notes[0].topicId, tid);
  assert.equal(p.summary.topics, 2);
});

t("기존 업무 완료(변경): 담당자 완료 발언이면 바로 반영 + 바꾸기 전 값 기록, 아니면 확인 필요", () => {
  const existing = new Map([["T1", { id: "T1", title: "설문 문항 초안", assigneeUserId: HANEUL, due: "2026-11-30", status: "in_progress" }]]);
  const ch = (ev: string): Candidate => ({ kind: "change", evidenceMessageIds: [ev], content: { taskId: "T1", changes: { status: { from: null, to: "done", doneEvidenceIds: [ev] } } } });
  const ok = planApply([ch("m-done")], ctx({ existingTasks: existing }));
  assert.deepEqual(ok.taskUpdates[0].before, { status: "in_progress" });
  assert.equal(ok.taskUpdates[0].set.status, "done");
  assert.equal(ok.log.find((l) => l.action === "update")?.entityId, "T1");
  const no = planApply([ch("m-heard")], ctx({ existingTasks: existing }));
  assert.equal(no.taskUpdates.length, 0);
  assert.equal(no.clarifications[0].field, "done");
});

t("모든 생성·변경이 change_log에 남음", () => {
  const p = planApply([task({ assigneeUserId: null })], ctx());
  assert.ok(p.log.some((l) => l.entity === "task" && l.action === "create"));
  assert.ok(p.log.filter((l) => l.entity === "clarification").length === p.clarifications.length);
});

let pass = 0;
for (const [name, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${name}`); } catch (e) { console.log(`FAIL  ${name}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

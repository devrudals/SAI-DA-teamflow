// 반영 계획 단위 테스트(DB·AI 없음, B안 통합 P8 규칙): 주제·논의 흐름만 바로 반영, 새 업무·결정·미결정·쟁점은 반영 대기 후보,
// 기존 업무 변경·완료는 제안(before/after), 새 업무 후보는 기존 업무와 비교. '해결됨' 반례(조건 B), 확인 필요 5개 상한(조건 D), 주제 묶기.
// 사용법: npm run test:apply
import assert from "node:assert/strict";
import { MAX_CHAT_QUESTIONS, isCompletion, planApply, verifyDone, type ApplyCtx, type MsgInfo, type Plan } from "../lib/analysis/apply.ts";
import type { CompareResult } from "../lib/analysis/compare.ts";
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
  content: { title: "설문 문항 초안", assigneeName: "하늘", assigneeUserId: HANEUL, due: "2026-11-30", dueComputed: false, status: "planned", doneEvidenceIds: [], requirements: null, ...o },
});
const doneWith = (ev: string) => planApply([task({ status: "done", doneEvidenceIds: [ev] }, ["m-assign", ev])], ctx());
const cand = (p: Plan, i = 0) => p.extractions.filter((e) => e.kind === "task")[i].content as Record<string, unknown>;

// ── 3차 결정: 무엇이 바로 반영되고 무엇이 후보가 되나 ──
t("바로 반영은 주제·논의 흐름만: 업무·결정·미결정·쟁점은 모두 반영 대기 후보", () => {
  const p = planApply([
    { kind: "topic", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { summary: "설문 방법 논의", title: "설문", ref: "new:s1:k1" } },
    { kind: "decision", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { content: "학과 단톡방에 배포" } },
    { kind: "undecided", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { content: "배포 날짜" } },
    { kind: "issue", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { summary: "문항 수" } },
    task({}, ["m-assign"], "new:s1:k1"),
  ], ctx());
  assert.equal(p.topics.length, 1);
  assert.equal(p.notes.length, 1);
  assert.deepEqual(p.extractions.map((e) => e.kind).sort(), ["decision", "issue", "task", "undecided"]);
  assert.equal(p.summary.pending, 4);
  // change_log(되돌리기 근거)에는 바로 반영한 주제·논의만
  assert.deepEqual([...new Set(p.log.map((l) => l.entity))].sort(), ["topic", "topic_note"]);
});
t("후보에도 주제 ID를 붙여 둠(승인하면 그 주제 아래로), 기존 주제는 새로 안 만듦", () => {
  const p = planApply([
    { kind: "topic", evidenceMessageIds: ["m-assign"], topicRef: "new:s1:k1", content: { summary: "설문 방법 논의", title: "설문", ref: "new:s1:k1" } },
    task({}, ["m-assign"], "new:s1:k1"),
    { kind: "issue", evidenceMessageIds: ["m-assign"], topicRef: "existing:P-OLD", content: { summary: "배포 시기" } },
  ], ctx());
  assert.equal(cand(p).topicId, p.topics[0].id);
  assert.equal(p.extractions.find((e) => e.kind === "issue")!.content.topicId, "P-OLD");
  assert.equal(p.summary.topics, 1);
});
t("새 업무 후보에 수행 조건·근거·담당 정보가 그대로 담김", () => {
  const p = planApply([task({ requirements: "10문항 이내" })], ctx());
  const c = cand(p);
  assert.equal(c.requirements, "10문항 이내");
  assert.equal(c.assigneeUserId, HANEUL);
  assert.deepEqual(p.extractions[0].evidence, ["m-assign"]);
});
t("개인 요청(담당 지정)은 분석할 때 만들지 않음(승인할 때 만듦), 정한 사람은 후보에 기록", () => {
  const p = planApply([task({})], ctx());
  assert.equal("nudges" in p, false);
  assert.equal(cand(p).assignedBy, SEOJUN);
  assert.equal(cand(p).assignedVia, "chat");
  const self = planApply([task({ title: "발표 자료" }, ["m-self"])], ctx());
  assert.equal(cand(self).assignedVia, "self");
});

// ── '해결됨' 검증(조건 B): 완료 후보도 서버가 다시 본다 ──
t("해결됨: 담당자 본인의 분명한 완료 발언이면 완료 후보", () => {
  const c = cand(doneWith("m-done"));
  assert.equal(c.status, "done");
  assert.deepEqual(c.doneEvidenceIds, ["m-done"]);
});
t("해결됨 반례: '아직 못 했어요' → 완료 아님, 끝났는지 확인 필요 표시", () => { const c = cand(doneWith("m-notyet")); assert.notEqual(c.status, "done"); assert.equal(c.doneVague, true); });
t("해결됨 반례: '다 했나요?'(질문, 다른 사람) → 완료 아님", () => assert.notEqual(cand(doneWith("m-ask")).status, "done"));
t("해결됨 반례: '내일까지 할게요'(앞으로) → 완료 아님", () => assert.notEqual(cand(doneWith("m-will")).status, "done"));
t("해결됨 반례: 담당자 아닌 사람의 '끝냈대요' → 완료 아님", () => assert.notEqual(cand(doneWith("m-heard")).status, "done"));
t("해결됨 반례: 다른 업무의 링크만 → 완료 아님", () => assert.notEqual(cand(doneWith("m-otherlink")).status, "done"));
t("해결됨: 담당자가 그 업무의 결과물 링크를 공유하면 완료 후보", () => assert.equal(cand(doneWith("m-ownlink")).status, "done"));
t("완료 문장 판별 함수", () => {
  assert.ok(isCompletion("최종본 올렸어요", "x"));
  assert.ok(!isCompletion("올렸어요?", "x"));
  assert.ok(!isCompletion("제출했대요", "x"));
  assert.deepEqual(verifyDone(["m-done"], null, "설문", msgs), []);
});

// ── 기존 업무와 비교 ──
const compareTasks = [
  { id: "T-SURVEY", title: "설문 문항 초안 작성", assigneeId: HANEUL, assigneeName: "하늘", due: "2026-11-28", requirements: null },
  { id: "T-PPT", title: "발표 자료 만들기", assigneeId: SEOJUN, assigneeName: "서준", due: "2026-12-05" },
];
t("새 업무 후보가 기존 업무와 겹치면 가장 비슷한 업무·유사도·바뀐 칸(마감)을 붙임", () => {
  const c = cand(planApply([task({})], ctx({ compareTasks })));
  const cmp = c.compare as CompareResult;
  assert.equal(cmp.type, "possible_duplicate");
  assert.equal(cmp.bestMatch?.taskId, "T-SURVEY");
  assert.ok(cmp.bestMatch!.score >= 0.16);
  assert.equal(cmp.changes?.due.changed, true);
  assert.equal(cmp.changes?.assignee.changed, false);
});
t("관계없는 새 업무는 새 업무 후보(겹침 없음)", () => {
  const beam = new Map([...msgs, ["m-beam", { senderMemberId: SEOJUN, content: "빔프로젝터는 제가 빌려 올게요", sentAt: "2026-11-27T09:05:00+09:00" }]]);
  const c = cand(planApply([task({ title: "빔프로젝터 대여", assigneeUserId: SEOJUN, due: null }, ["m-beam"])], ctx({ compareTasks, messages: beam })));
  assert.equal((c.compare as CompareResult).type, "new_candidate");
});
t("비교할 업무가 없으면 새 업무 후보", () => assert.equal((cand(planApply([task({})], ctx())).compare as CompareResult).type, "new_candidate"));

// ── 기존 업무 변경은 제안(before/after)으로만 ──
const existing = new Map([["T1", { id: "T1", title: "설문 문항 초안", assigneeUserId: HANEUL, due: "2026-11-30", status: "in_progress", requirements: null }]]);
t("LLM이 가리킨 마감 변경 → 제안(before/after), 업무는 바꾸지 않음", () => {
  const p = planApply([{ kind: "change", evidenceMessageIds: ["m-will"], content: { taskId: "T1", reason: "마감 연기", changes: { due: { from: "2026-11-30", to: "2026-12-02", computed: true } } } }], ctx({ existingTasks: existing }));
  assert.equal(p.proposals.length, 1);
  assert.deepEqual(p.proposals[0].before, { due: "2026-11-30" });
  assert.deepEqual(p.proposals[0].after, { due: { from: "2026-11-30", to: "2026-12-02", computed: true, dueText: null } });
  assert.equal(p.log.length, 0);
});
t("담당자 변경: 팀원과 연결 안 된 이름도 제안으로(승인할 때 사람이 고름), 수행 조건 변경도 제안", () => {
  const p = planApply([
    { kind: "change", evidenceMessageIds: ["m-assign"], content: { taskId: "T1", changes: { assignee: { from: "하늘", to: "도윤", toUserId: null } } } },
  ], ctx({ existingTasks: existing }));
  assert.equal((p.proposals[0].after.assignee as { toUserId: string | null }).toUserId, null);
  const r = planApply([{ kind: "change", evidenceMessageIds: ["m-assign"], content: { taskId: "T1", changes: { requirements: { from: null, to: "10문항" } } } }], ctx({ existingTasks: existing }));
  assert.deepEqual(r.proposals[0].after.requirements, { from: null, to: "10문항" });
});
t("기존 업무 완료: 담당자 완료 발언이면 완료 제안, 아니면 끝났는지 확인 필요(업무는 그대로)", () => {
  const ch = (ev: string): Candidate => ({ kind: "change", evidenceMessageIds: [ev], content: { taskId: "T1", changes: { status: { from: null, to: "done", doneEvidenceIds: [ev] } } } });
  const ok = planApply([ch("m-done")], ctx({ existingTasks: existing }));
  assert.deepEqual(ok.proposals[0].before, { status: "in_progress" });
  assert.equal((ok.proposals[0].after.status as { to: string }).to, "done");
  const no = planApply([ch("m-heard")], ctx({ existingTasks: existing }));
  assert.equal(no.proposals.length, 0);
  assert.equal(no.clarifications[0].field, "done");
});
t(`확인 필요(기존 업무 완료 애매): 업로드 1건당 ${MAX_CHAT_QUESTIONS}개까지만 대화에서`, () => {
  const ex = new Map(Array.from({ length: 7 }, (_, i) => [`E${i}`, { id: `E${i}`, title: `업무${i}`, assigneeUserId: HANEUL, due: null, status: "planned" }]));
  const cands: Candidate[] = [...ex.keys()].map((id) => ({ kind: "change", evidenceMessageIds: ["m-heard"], content: { taskId: id, changes: { status: { to: "done", doneEvidenceIds: ["m-heard"] } } } }));
  const p = planApply(cands, ctx({ existingTasks: ex }));
  assert.equal(p.clarifications.length, 7);
  assert.equal(p.clarifications.filter((c) => c.askInChat).length, MAX_CHAT_QUESTIONS);
  const p2 = planApply(cands.slice(0, 1), ctx({ existingTasks: ex, askedSoFar: 5 }));
  assert.equal(p2.clarifications.filter((c) => c.askInChat).length, 0);
});

// ── 후속 완료 확인(A57): AI가 '끝남'을 붙이지 않아도 같은 대화의 담당자 본인 완료 발언이면 완료 후보·제안 ──
const fmsgs = new Map<string, MsgInfo>([
  ["f-take", { senderMemberId: SEOJUN, content: "회의록은 제가 정리해서 금요일까지 올릴게요", sentAt: "2026-11-17T20:08:00+09:00" }],
  ["f-done", { senderMemberId: SEOJUN, content: "회의록 정리 끝났어요. 단톡방에 올렸어요", sentAt: "2026-11-21T17:50:00+09:00" }],
  ["f-take2", { senderMemberId: HANEUL, content: "경쟁 서비스 조사는 제가 할게요", sentAt: "2026-11-24T20:30:00+09:00" }],
  ["f-almost", { senderMemberId: HANEUL, content: "경쟁 서비스 조사 거의 다 했어요", sentAt: "2026-11-29T14:00:00+09:00" }],
  ["f-other", { senderMemberId: SEOJUN, content: "경쟁 서비스 조사 끝났어요", sentAt: "2026-11-29T14:01:00+09:00" }],
]);
const ftask = (title: string, who: string, ev: string) => ({ kind: "task" as const, evidenceMessageIds: [ev], topicRef: null, content: { title, assigneeName: "x", assigneeUserId: who, due: null, dueComputed: false, status: "planned", doneEvidenceIds: [] } });
t("후속 완료: 맡은 뒤 담당자 본인이 '정리 끝났어요·올렸어요' → 완료 후보(근거는 그 완료 메시지)", () => {
  const c = cand(planApply([ftask("회의록 정리", SEOJUN, "f-take")], ctx({ messages: fmsgs })));
  assert.equal(c.status, "done");
  assert.deepEqual(c.doneEvidenceIds, ["f-done"]);
});
t("후속 완료: 담당자의 '거의 다 했어요'는 완료 아님 → 끝났는지 확인 필요 표시, 다른 사람의 '끝났어요'는 무시", () => {
  const c = cand(planApply([ftask("경쟁 서비스 조사", HANEUL, "f-take2")], ctx({ messages: fmsgs })));
  assert.notEqual(c.status, "done");
  assert.equal(c.doneVague, true);
});
t("후속 완료(기존 업무): AI가 변경을 빠뜨려도 담당자 본인 완료 발언이면 완료 제안(업무는 승인 전까지 그대로)", () => {
  const ex = new Map([["EX1", { id: "EX1", title: "회의록 정리", assigneeUserId: SEOJUN, due: null, status: "planned" }]]);
  const p = planApply([], ctx({ messages: fmsgs, existingTasks: ex }));
  assert.deepEqual(p.proposals.map((u) => [u.taskId, (u.after.status as { to: string }).to, u.before.status]), [["EX1", "done", "planned"]]);
  assert.equal(p.log.length, 0);
});

let pass = 0;
for (const [name, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${name}`); } catch (e) { console.log(`FAIL  ${name}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

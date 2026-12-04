// 기존 업무 비교 단위 테스트(DB·AI 없음). B안 test/records.test.js의 비교 사례 2개를 옮기고, B안 코드가 옆 폴더(../SAI_DA)에 있으면
// 같은 입력으로 B안 점수도 계산해 소수 셋째 자리까지 같은지 본다(B안 파일은 읽기만 함).
// 사용법: npm run test:compare
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { compareTaskCandidate, DUPLICATE_THRESHOLD, textSimilarity } from "../lib/analysis/compare.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);

const B_PATH = resolve("../SAI_DA/src/analysis/compare.js");
type BResult = { type: string; uncertain: boolean; candidates: { taskId: string; score: number }[]; changes: { assignee: { changed: boolean }; dueDate: { changed: boolean } } | null };
const B = existsSync(B_PATH) ? (createRequire(import.meta.url)(B_PATH) as { compareTaskCandidate: (i: unknown, t: unknown[], e?: unknown[]) => BResult }) : null;
const scores: string[] = [];

// B안 사례 1: 제목이 '새 업무 후보'(B안은 이 제목을 무시하고 내용으로 비교) → 우리 쪽은 제목을 비워 같은 조건으로
const details = "도윤은 인터뷰 질문지를 작성해야 합니다.";
t("겹칠 수 있는 업무 + 담당자·마감 변경 감지(B안 사례 1)", () => {
  const r = compareTaskCandidate(
    { title: "", details, requirements: "인터뷰 질문지를 작성해야 합니다.", assigneeId: "member-new", assigneeName: "도윤", due: "2026-12-20", uncertain: true },
    [{ id: "task-existing", title: "인터뷰 질문지 작성", description: "인터뷰 질문지를 작성합니다.", requirements: "인터뷰 5명 기준", assigneeId: "member-old", assigneeName: "민지", due: "2026-12-15" }],
    [details],
  );
  assert.equal(r.type, "possible_duplicate");
  assert.equal(r.uncertain, true);
  assert.equal(r.changes?.assignee.changed, true);
  assert.equal(r.changes?.due.changed, true);
  scores.push(`사례 1 우리 ${r.candidates[0].score}`);
  if (B) {
    const b = B.compareTaskCandidate(
      { title: "새 업무 후보", details, requirements: "인터뷰 질문지를 작성해야 합니다.", assignee_name: "도윤", assignee_id: "member-new", assignee_display_name: "도윤", due_at: "2026-12-20T14:59:00.000Z", confidence: "medium", uncertainty: "마감과 근거를 확인해 주세요." },
      [{ id: "task-existing", title: "인터뷰 질문지 작성", description: "인터뷰 질문지를 작성합니다.", requirements: "인터뷰 5명 기준", assignee_id: "member-old", assignee_name: "민지", due_at: "2026-12-15T14:59:00.000Z", updated_at: new Date("2026-11-30T00:00:00.000Z") }],
      [{ excerpt: details }],
    );
    assert.equal(b.type, r.type);
    assert.equal(b.uncertain, r.uncertain);
    assert.equal(b.changes?.assignee.changed, r.changes?.assignee.changed);
    assert.equal(b.changes?.dueDate.changed, r.changes?.due.changed);
    assert.equal(b.candidates[0].score, r.candidates[0].score);
    scores[scores.length - 1] += ` / B안 ${b.candidates[0].score}`;
  }
});

// B안 사례 2: 관계없는 후보는 새 업무
t("관계없는 후보는 새 업무(B안 사례 2)", () => {
  const r = compareTaskCandidate({ title: "", details: "빔프로젝터 모델을 조사해야 합니다.", requirements: "", uncertain: true }, [
    { id: "task-1", title: "인터뷰 질문지 작성", description: "인터뷰 질문지를 만듭니다.", requirements: "", assigneeName: null, assigneeId: null, due: null },
  ]);
  assert.equal(r.type, "new_candidate");
  assert.equal(r.uncertain, true);
  assert.equal(r.changes, null);
  scores.push(`사례 2 우리 ${r.candidates[0].score}`);
  if (B) {
    const b = B.compareTaskCandidate({ title: "새 업무 후보", details: "빔프로젝터 모델을 조사해야 합니다.", requirements: "", confidence: "low", uncertainty: "확인 필요" }, [
      { id: "task-1", title: "인터뷰 질문지 작성", description: "인터뷰 질문지를 만듭니다.", requirements: "", assignee_name: null, assignee_id: null, due_at: null, updated_at: new Date() },
    ]);
    assert.equal(b.type, r.type);
    assert.equal(b.uncertain, r.uncertain);
    assert.equal(b.candidates[0].score, r.candidates[0].score);
    scores[scores.length - 1] += ` / B안 ${b.candidates[0].score}`;
  }
});

// 이 저장소에서 더한 것: 실제 제목이 있는 후보, 상위 5개, 바뀐 칸만 '바뀜'
t("같은 업무를 다른 말로: 마감만 바뀜(제목·담당 그대로)", () => {
  const r = compareTaskCandidate({ title: "1차 아이디어 기획안 공유", assigneeId: "u1", assigneeName: "이경민", due: "2026-11-09" }, [
    { id: "a", title: "1차 아이디어 기획안 공유", assigneeId: "u1", assigneeName: "이경민", due: "2026-11-07" },
    { id: "b", title: "발표 자료 만들기", assigneeId: "u2", assigneeName: "김하늘", due: "2026-11-20" },
  ]);
  assert.equal(r.bestMatch?.taskId, "a");
  assert.ok(r.bestMatch!.score >= DUPLICATE_THRESHOLD);
  assert.equal(r.changes?.due.changed, true);
  assert.equal(r.changes?.title.changed, false);
  assert.equal(r.changes?.assignee.changed, false);
  assert.equal(r.changes?.requirements.changed, false);
});
t("후보에 없는 값은 '바뀜'이 아님(기존 값을 지우지 않음)", () => {
  const r = compareTaskCandidate({ title: "설문 문항 초안" }, [{ id: "a", title: "설문 문항 초안 작성", assigneeName: "하늘", due: "2026-11-30", requirements: "10문항" }]);
  assert.equal(r.type, "possible_duplicate");
  assert.equal(r.changes?.assignee.changed, false);
  assert.equal(r.changes?.due.changed, false);
  assert.equal(r.changes?.requirements.changed, false);
});
t("상위 5개만, 점수 높은 순", () => {
  const tasks = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, title: `설문 ${"조사 ".repeat(i)}작업` }));
  const r = compareTaskCandidate({ title: "설문 작업" }, tasks);
  assert.equal(r.candidates.length, 5);
  assert.ok(r.candidates.every((c, i) => i === 0 || r.candidates[i - 1].score >= c.score));
});
t("기존 업무가 없으면 새 업무", () => assert.equal(compareTaskCandidate({ title: "x 작업" }, []).type, "new_candidate"));
t("문장 유사도: 같은 글 1, 다른 글 0", () => {
  assert.equal(Number(textSimilarity("인터뷰 질문지", "인터뷰 질문지").toFixed(3)), 1);
  assert.equal(textSimilarity("빔프로젝터", "설문지"), 0);
});

let failed = 0;
for (const [name, f] of tests) {
  try { f(); console.log(`PASS  ${name}`); } catch (e) { failed++; console.log(`FAIL  ${name} — ${(e as Error).message}`); }
}
console.log(B ? `B안 코드와 점수 비교: ${scores.join(", ")}` : "B안 코드(../SAI_DA)가 없어 B안 점수 비교는 건너뜀");
console.log(`\n${tests.length - failed}/${tests.length} 통과`);
process.exit(failed ? 1 : 0);

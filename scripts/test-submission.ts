// 결과물 제출 규칙 단위 테스트(DB·AI 없음): 지각 판정(마감일 23:59 서울을 넘기면 지각, 지각 분은 올림·최소 1분), 제출 상태 4가지, 링크 검사.
// 사용법: npm run test:submission
import assert from "node:assert/strict";
import { checkLink, deadlineEnd, lateMinutes, lateText, submissionState } from "../lib/model/submission.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const at = (s: string) => new Date(s);

t("마감 끝 = 다음 날 00:00(서울)", () => assert.equal(deadlineEnd("2026-11-09").toISOString(), "2026-11-09T15:00:00.000Z"));
t("정시: 마감일 23:59:59(서울)까지는 지각 아님", () => {
  assert.equal(lateMinutes("2026-11-09", at("2026-11-09T23:59:59+09:00")), 0);
  assert.equal(lateMinutes("2026-11-09", at("2026-11-08T10:00:00+09:00")), 0);
});
t("지각: 다음 날 00:00:30 → 1분, 00:30 → 30분, 하루 뒤 01:00 → 1500분", () => {
  assert.equal(lateMinutes("2026-11-09", at("2026-11-10T00:00:00+09:00")), 1);
  assert.equal(lateMinutes("2026-11-09", at("2026-11-10T00:00:30+09:00")), 1);
  assert.equal(lateMinutes("2026-11-09", at("2026-11-10T00:30:00+09:00")), 30);
  assert.equal(lateMinutes("2026-11-09", at("2026-11-11T01:00:00+09:00")), 1500);
});
t("마감 없는 업무는 지각 없음", () => assert.equal(lateMinutes(null, at("2030-01-01T00:00:00Z")), 0));
t("지각 글: 30분 늦음 / 1시간 늦음 / 1일 1시간 늦음", () => {
  assert.equal(lateText(30), "30분 늦음");
  assert.equal(lateText(60), "1시간 늦음");
  assert.equal(lateText(1500), "1일 1시간 늦음");
  assert.equal(lateText(0), "정시");
});

const now = at("2026-11-12T12:00:00+09:00");
t("제출 상태: 낸 적 없음 + 마감 전 → 미제출", () => assert.equal(submissionState("2026-11-20", [], now), "not_submitted"));
t("제출 상태: 낸 적 없음 + 마감 지남 → 마감 지남·미제출", () => assert.equal(submissionState("2026-11-10", [], now), "overdue"));
t("제출 상태: 마감 없음 + 낸 적 없음 → 미제출", () => assert.equal(submissionState(null, [], now), "not_submitted"));
t("제출 상태: 정시 제출 → 제출 완료, 지각으로만 → 지각 제출", () => {
  assert.equal(submissionState("2026-11-10", [{ submittedAt: "x", lateMinutes: 0 }], now), "submitted");
  assert.equal(submissionState("2026-11-10", [{ submittedAt: "x", lateMinutes: 90 }], now), "late_submitted");
});
t("제출 상태: 정시에 낸 뒤 늦게 다시 내도 제출 완료(다시 낸 것은 이력)", () =>
  assert.equal(submissionState("2026-11-10", [{ submittedAt: "b", lateMinutes: 60 }, { submittedAt: "a", lateMinutes: 0 }], now), "submitted"));

t("링크: https만", () => {
  assert.ok("url" in checkLink(" https://docs.example.com/a?b=1 "));
  assert.equal((checkLink("https://docs.example.com/a ") as { url: string }).url, "https://docs.example.com/a");
  for (const bad of ["http://docs.example.com", "javascript:alert(1)", "ftp://x.y", "docs.example.com", "", "https://", "https://a b.com"]) assert.ok("error" in checkLink(bad), bad);
});
t("링크: 2,000자까지(2,001자는 거부)", () => {
  const base = "https://example.com/";
  assert.ok("url" in checkLink(base + "a".repeat(2000 - base.length)));
  assert.ok("error" in checkLink(base + "a".repeat(2001 - base.length)));
});

let pass = 0;
for (const [name, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${name}`); } catch (e) { console.log(`FAIL  ${name}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

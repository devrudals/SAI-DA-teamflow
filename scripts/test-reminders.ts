// 10단계 규칙 단위 테스트(DB·AI 없음). 사용법: npm run test:reminders
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inQuietHours } from "../lib/kakao/message-text.ts";
import { DEFAULT_QUIET_HOURS, effectiveQuietHours, hasDiscussion, kstDate, PARTICIPATION_RULE, participationTargets, segmentSummary, type SegMsg } from "../lib/reminders/rules.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const msgs = (n: number, speakers: [string, string | null][], q = true): SegMsg[] =>
  Array.from({ length: n }, (_, i) => {
    const [name, uid] = speakers[i % speakers.length];
    return { id: `m${i}`, senderName: name, memberUserId: uid, content: i === 0 && q ? "발표는 누가 할까요?" : `메시지 ${i}` };
  });
const team = [
  { userId: "A", requestsEnabled: true },
  { userId: "B", requestsEnabled: true },
  { userId: "C", requestsEnabled: true },
  { userId: "D", requestsEnabled: false },
];

t("사용자가 정한 값: 메시지 10개·참여자 2명·사람당 하루 1회·금지 23~9시", () => {
  assert.deepEqual(PARTICIPATION_RULE, { minMessages: 10, minParticipants: 2, perPersonPerDay: 1 });
  assert.deepEqual(DEFAULT_QUIET_HOURS, { from: 23, to: 9 });
});
t("10개·2명·질문 있음 → 말하지 않은 연결된 팀원(C)만, 끈 사람(D) 제외", () =>
  assert.deepEqual(participationTargets(msgs(10, [["가", "A"], ["나", "B"]]), [], team), ["C"]));
t("메시지 9개 → 없음", () => assert.deepEqual(participationTargets(msgs(9, [["가", "A"], ["나", "B"]]), [], team), []));
t("참여자 1명 → 없음", () => assert.deepEqual(participationTargets(msgs(12, [["가", "A"]]), [], team), []));
t("질문·투표·결정이 없으면 → 없음", () => assert.deepEqual(participationTargets(msgs(12, [["가", "A"], ["나", "B"]], false), [], team), []));
t("물음표 없어도 분석 후보에 결정·미결정·쟁점이 있으면 → 대상", () => {
  assert.deepEqual(participationTargets(msgs(12, [["가", "A"], ["나", "B"]], false), ["undecided"], team), ["C"]);
  assert.equal(hasDiscussion(msgs(3, [["가", "A"]], false), ["topic"]), false);
});
t("'투표'라는 말도 논의로 봄", () => assert.equal(hasDiscussion([{ id: "x", senderName: "가", memberUserId: null, content: "투표로 정해요" }], []), true));
t("이름이 연결 안 된 사람의 메시지는 누구의 발언으로도 세지 않음(추측 금지)", () =>
  assert.deepEqual(participationTargets(msgs(10, [["가", "A"], ["모르는이름", null]]), [], team), ["B", "C"]));
t("알림 금지 시간: 꺼짐 → null, 값 없음 → 기본 23~9, 직접 정한 값 → 그대로", () => {
  assert.equal(effectiveQuietHours(false, 22, 7), null);
  assert.deepEqual(effectiveQuietHours(true, null, null), { from: 23, to: 9 });
  assert.deepEqual(effectiveQuietHours(true, 22, 7), { from: 22, to: 7 });
});
const kst = (h: number) => new Date(Date.UTC(2026, 10, 28, (h - 9 + 24) % 24, 10));
t("기본 금지 시간 23~9시: 23·2·8시는 금지, 9시(Cron 시간대)·12시는 아님", () => {
  for (const h of [23, 2, 8]) assert.equal(inQuietHours(23, 9, kst(h)), true, `${h}시`);
  for (const h of [9, 12]) assert.equal(inQuietHours(23, 9, kst(h)), false, `${h}시`);
});
t("Cron 0 0 * * *(UTC) = 한국 9시대 → 9:00~9:59 모두 금지 시간 밖", () => {
  for (const m of [0, 30, 59]) assert.equal(inQuietHours(23, 9, new Date(Date.UTC(2026, 10, 28, 0, m))), false);
});
t("한국 날짜: UTC 15시 = 다음 날 0시", () => {
  assert.equal(kstDate(new Date("2026-11-28T14:59:00Z")), "2026-11-28");
  assert.equal(kstDate(new Date("2026-11-28T15:00:00Z")), "2026-11-29");
  assert.equal(kstDate(new Date("2026-11-28T15:00:00Z"), 1), "2026-11-30");
});
t("한 줄 요약: 주제 → 미결정 → 결정 → 쟁점 순, 없으면 시간 범위(사실)만", () => {
  assert.equal(segmentSummary([{ kind: "decision", text: "에타로" }, { kind: "topic", text: "설문 배포" }], "", ""), "설문 배포");
  assert.equal(segmentSummary([], "2026-11-27T10:00:00Z", "2026-11-27T10:12:00Z"), "11/27 19:00~19:12 대화");
});
t("vercel.json: 하루 1번(Hobby 제한 안), UTC 0시", () => {
  const v = JSON.parse(readFileSync("vercel.json", "utf8"));
  assert.deepEqual(v.crons, [{ path: "/api/cron/reminders", schedule: "0 0 * * *" }]);
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

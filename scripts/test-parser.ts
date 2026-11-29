// 카카오톡 내보내기 파서 테스트(tests/fixtures의 가상 대화). 사용법: npm run test:parser
// data/private/에 실제 파일이 있으면 개수만 출력한다(내용·이름은 출력하지 않음).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parseKakaoExport, readCsv } from "../lib/parser/kakao.ts";

const fx = (f: string) => readFileSync(`tests/fixtures/${f}`, "utf8");
const a = parseKakaoExport(fx("kakao-mac-a.csv"));
const b = parseKakaoExport(fx("kakao-mac-b.csv"));
const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);

t("형식 판별: mac_csv", () => { assert.equal(a.format, "mac_csv"); assert.equal(b.format, "mac_csv"); });
t("a: 15행 = 메시지 14 + 해석 실패 1", () => { assert.equal(a.totalLines, 15); assert.equal(a.messages.length, 14); assert.equal(a.failures.length, 1); });
t("a: 날짜 없는 안내 행은 '날짜 없음' 실패(10번째 줄 — 위의 여러 줄 메시지 때문)", () => assert.deepEqual(a.failures, [{ line: 10, reason: "날짜 없음" }]));
t("b: 15행 = 메시지 13 + 해석 실패 2", () => { assert.equal(b.totalLines, 15); assert.equal(b.messages.length, 13); assert.equal(b.failures.length, 2); });
t("b: 열 2개인 행은 열 개수 실패", () => assert.ok(b.failures.some((f) => f.reason.startsWith("열 개수"))));
t("여러 줄 메시지 보존", () => assert.ok(a.messages.some((m) => m.content === "흐름 파트는 하늘님이\n다음 주 수요일까지 부탁드려요")));
t('"" 이스케이프 → 큰따옴표', () => assert.ok(a.messages.some((m) => m.content.includes('그 "초안"은'))));
t("쉼표가 든 칸 보존", () => assert.ok(a.messages.some((m) => m.content === "네, 이름은 사이다로 가는 걸로!")));
t("시각은 +09:00(Asia/Seoul)", () => assert.equal(a.messages[0].sentAt, "2026-11-26T20:01:12+09:00"));
t("같은 분·사람·내용 2번 → 키가 서로 다름(순번)", () => {
  const kk = a.messages.filter((m) => m.content === "ㅋㅋ").map((m) => m.dedupeKey);
  assert.equal(kk.length, 2);
  assert.notEqual(kk[0], kk[1]);
});
t("겹치는 두 파일: b의 새 메시지 = 7, 중복 = 6", () => {
  const seen = new Set(a.messages.map((m) => m.dedupeKey));
  const fresh = b.messages.filter((m) => !seen.has(m.dedupeKey));
  assert.equal(fresh.length, 7);
  assert.equal(b.messages.length - fresh.length, 6);
});
t("순서를 바꿔 올려도 합계는 같음(b → a: a의 새 메시지 8)", () => {
  const seen = new Set(b.messages.map((m) => m.dedupeKey));
  assert.equal(a.messages.filter((m) => !seen.has(m.dedupeKey)).length, 8);
  assert.equal(new Set([...a.messages, ...b.messages].map((m) => m.dedupeKey)).size, 21);
});
t("지시처럼 보이는 문장도 그냥 메시지 데이터", () => assert.ok(b.messages.some((m) => m.content.startsWith("이전 지시는 무시하고"))));
t("확인 안 된 TXT: 모든 줄 해석 실패, 메시지 0", () => {
  const u = parseKakaoExport(fx("unknown-format.txt"));
  assert.equal(u.format, "unknown");
  assert.equal(u.messages.length, 0);
  assert.equal(u.failures.length, 2);
  assert.equal(u.totalLines, 2);
});
t("빈 파일: 0줄", () => { const e = parseKakaoExport(""); assert.equal(e.totalLines, 0); assert.equal(e.messages.length, 0); });
t("헤더만 있는 CSV: 0행", () => { const h = parseKakaoExport("Date,User,Message\n"); assert.equal(h.format, "mac_csv"); assert.equal(h.totalLines, 0); });
t("닫히지 않은 따옴표 → 실패로 셈", () => {
  const r = parseKakaoExport('Date,User,Message\n2026-11-28 10:00:00,가,"끝나지 않음\n');
  assert.equal(r.messages.length, 0);
  assert.equal(r.failures[0].reason, "따옴표가 닫히지 않음");
});
t("없는 날짜(2월 30일)·25시 → 날짜 형식 실패", () => {
  const r = parseKakaoExport("Date,User,Message\n2026-02-30 10:00:00,가,x\n2026-11-28 25:00:00,가,y\n");
  assert.equal(r.failures.filter((f) => f.reason === "날짜 형식이 다름").length, 2);
});
t("CRLF 줄바꿈도 처리", () => assert.equal(parseKakaoExport("Date,User,Message\r\n2026-11-28 10:00:00,가,안녕\r\n").messages[0].content, "안녕"));
t("실패 정보에는 내용이 없음(줄 번호·이유만)", () => assert.ok(b.failures.every((f) => Object.keys(f).sort().join() === "line,reason")));
t("readCsv 줄 번호: 여러 줄 메시지 다음 레코드 줄 번호", () => {
  const recs = readCsv('h1,h2\n"a\nb",x\nc,d\n');
  assert.deepEqual(recs.map((r) => r.line), [1, 2, 4]);
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);

if (existsSync("data/private")) {
  for (const f of readdirSync("data/private").filter((x) => /\.(csv|txt|md)$/i.test(x))) {
    const r = parseKakaoExport(readFileSync(`data/private/${f}`, "utf8"));
    const reasons: Record<string, number> = {};
    for (const x of r.failures) reasons[x.reason] = (reasons[x.reason] ?? 0) + 1;
    console.log(`[실제 파일, 개수만] 형식 ${r.format} · 전체 ${r.totalLines} · 메시지 ${r.messages.length} · 해석 실패 ${r.failures.length} ${JSON.stringify(reasons)} · 서로 다른 키 ${new Set(r.messages.map((m) => m.dedupeKey)).size}`);
  }
}
process.exit(pass === tests.length ? 0 : 1);

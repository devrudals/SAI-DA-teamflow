// 카카오톡 내보내기 파서 테스트(tests/fixtures의 가상 대화). 사용법: npm run test:parser
// data/private/에 실제 파일이 있으면 개수만 출력한다(내용·이름은 출력하지 않음).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileKey, looksLikeKakaoTxt, parseKakaoExport, readCsv } from "../lib/parser/kakao.ts";
import { findDocDate, splitBlocks } from "../lib/parser/document.ts";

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
  const u = parseKakaoExport(fx("unknown-format.txt"), { filename: "unknown-format.txt" });
  assert.equal(u.format, "kakao_txt"); // 휴대폰·윈도우 카톡 TXT처럼 보이면 읽지 않고 '대기'(표본 확인 전)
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

// ── 리디자인 v2 P3: 문서 형식·형식 판별·HMAC 키·파일 중복 ──
const KEY = "test_hmac_key_not_secret_0000000000000000000";
t("회의록 MD: 제목·문단 단위, 말한 사람 없음, 문서 안 날짜", () => {
  const r = parseKakaoExport(fx("meeting-notes.md"), { filename: "notes.md", hmacKey: KEY, now: new Date("2026-12-01T00:00:00Z") });
  assert.equal(r.format, "document_md");
  assert.ok(r.messages.length >= 8);
  assert.ok(r.messages.every((m) => m.senderName === "" && !m.isSystem));
  assert.equal(r.messages[0].content, "생성형AI 7조 3차 회의록 (2026년 12월 3일)");
  assert.ok(r.messages[0].sentAt.startsWith("2026-12-03T09:00:00"));
  assert.ok(r.messages[1].sentAt > r.messages[0].sentAt, "문단 순서대로 시각이 늘어남");
});
t("회의록 TXT: 같은 문단이 두 번이면 둘 다 남고 키가 다름", () => {
  const r = parseKakaoExport(fx("meeting-notes.txt"), { filename: "memo.txt", hmacKey: KEY, now: new Date("2026-12-01T00:00:00Z") });
  assert.equal(r.format, "document_txt");
  const same = r.messages.filter((m) => m.content.startsWith("설문 문항은"));
  assert.equal(same.length, 2);
  assert.notEqual(same[0].dedupeKey, same[1].dedupeKey);
  assert.ok(r.messages[0].sentAt.startsWith("2026-12-03"));
});
t("문서 날짜: 연도 없는 '12월 3일'은 올해, 없으면 null", () => {
  assert.equal(findDocDate("회의 12월 3일", new Date("2026-06-01T00:00:00Z")), "2026-12-03");
  assert.equal(findDocDate("날짜 없음", new Date()), null);
  assert.equal(findDocDate("2026년 2월 30일", new Date()), null);
});
t("문서 문단: 빈 줄로 나누고, MD 제목은 따로", () => {
  assert.deepEqual(splitBlocks("# 제목\n본문 1\n본문 2\n\n다음", true).map((b) => b.content), ["제목", "본문 1\n본문 2", "다음"]);
});
t("확장자가 TXT·MD가 아니고 형식도 모르면 거절(이유와 함께)", () => {
  const r = parseKakaoExport("아무 글", { filename: "x.csv" });
  assert.equal(r.format, "unknown");
  assert.equal(r.failures[0].reason, "확인된 내보내기 형식이 아님");
});
t("카톡 TXT 모양 알아보기(머리말·날짜 줄·[이름] [시각])", () => {
  assert.ok(looksLikeKakaoTxt("가나 님과 카카오톡 대화\n저장한 날짜 : 2026-12-01\n\n--------------- 2026년 12월 1일 월요일 ---------------\n[가] [오후 3:05] 안녕"));
  assert.ok(!looksLikeKakaoTxt("# 회의록\n오늘은 설문을 정했다.\n다음 주에 발표"));
});
t("HMAC 키: 비밀값이 다르면 키가 다르고, 같으면 같음", () => {
  const p = (k?: string) => parseKakaoExport(fx("kakao-mac-a.csv"), { hmacKey: k }).messages[0].dedupeKey;
  assert.equal(p(KEY), p(KEY));
  assert.notEqual(p(KEY), p(KEY + "x"));
  assert.notEqual(p(KEY), p(undefined));
});
t("파일 중복 키: BOM·CRLF 차이는 같은 파일, 내용이 다르면 다른 파일", () => {
  const a1 = fx("kakao-mac-a.csv");
  assert.equal(fileKey(a1, KEY), fileKey("\uFEFF" + a1.replace(/\n/g, "\r\n"), KEY));
  assert.notEqual(fileKey(a1, KEY), fileKey(fx("kakao-mac-b.csv"), KEY));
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

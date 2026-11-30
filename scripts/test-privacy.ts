// 민감 정보 가리기 단위 테스트(가짜 값만). 사용법: npm run test:privacy
import assert from "node:assert/strict";
import { maskSensitive } from "../lib/privacy/mask.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
const m = (s: string) => maskSensitive(s);

t("휴대폰 번호 두 형태와 +82", () => {
  assert.equal(m("연락은 010-1234-5678로").text, "연락은 [전화번호]로");
  assert.equal(m("01012345678 번호예요").text, "[전화번호] 번호예요");
  assert.equal(m("+82 10-1234-5678").text, "[전화번호]");
  assert.equal(m("010.1234.5678").count, 1);
});

t("지역번호 전화", () => {
  assert.equal(m("과사무실 02-123-4567").text, "과사무실 [전화번호]");
  assert.equal(m("051-987-6543").count, 1);
});

t("이메일", () => {
  assert.equal(m("메일 fake.student@example.com 으로").text, "메일 [이메일] 으로");
});

t("주민번호 형태", () => {
  assert.equal(m("900101-1234567").text, "[주민번호]");
  assert.equal(m("주민 0302154123456 아님").count, 0); // 하이픈 없는 13자리는 형태가 달라 그대로(전화번호도 아님)
});

t("계좌번호: 은행 이름 뒤, 하이픈 3덩어리", () => {
  assert.equal(m("국민 123456-78-901234 으로 보내 주세요").text, "국민 [계좌번호] 으로 보내 주세요");
  assert.equal(m("카카오뱅크 3333012345678").text, "카카오뱅크 [계좌번호]");
  assert.equal(m("계좌: 110-123-456789").text, "계좌: [계좌번호]");
  assert.equal(m("123456-78-901234").count, 1);
});

t("가리면 안 되는 숫자: 날짜·시각·금액·학번·방 번호·주차", () => {
  for (const s of ["2026-12-01 회의", "12/3까지", "15:30에 봐요", "회비 15,000원", "학번 2023123456", "공학관 305호", "3주차 발표", "2026.12.03", "D-3", "11-25 마감", "1-2-3 순서"]) {
    const r = m(s);
    assert.equal(r.count, 0, `${s} → ${r.text}`);
  }
});

t("여러 개면 개수를 셈, 종류별로도", () => {
  const r = m("010-1111-2222, a@b.co, 국민 123456-78-901234");
  assert.equal(r.count, 3);
  assert.deepEqual(r.kinds, { 이메일: 1, 계좌번호: 1, 전화번호: 1 });
});

let pass = 0;
for (const [n, f] of tests) {
  try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message.split("\n")[0]}`); }
}
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

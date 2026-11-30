// 민감 정보 가리기(설계 §5.4). AI로 보내기 전, 저장하는 단계에서 전화번호·이메일·계좌번호·주민번호 형태를 가린다.
// 가린 자리에는 종류만 남긴다(예: "[전화번호]"). 원문은 저장하지 않는다. 외부 패키지·server-only 없음(테스트용).
// 가리면 안 되는 것: 날짜(2026-12-01, 12/3), 시각(15:30), 금액(15,000원), 학번 같은 10자리 숫자(은행 이름이 붙지 않으면).

export type MaskKind = "주민번호" | "전화번호" | "이메일" | "계좌번호";
export type MaskResult = { text: string; count: number; kinds: Partial<Record<MaskKind, number>> };

const BANK = "(?:국민|신한|우리|하나|농협|기업|카카오\\s?뱅크|카뱅|토스\\s?뱅크|토스|케이\\s?뱅크|새마을|우체국|수협|대구|부산|광주|전북|경남|SC|씨티|신협|은행|계좌)";

const RULES: [MaskKind, RegExp][] = [
  // 주민번호 형태: 생년월일 6자리 - 성별 1~4로 시작하는 7자리
  ["주민번호", /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s?-\s?[1-4]\d{6}(?!\d)/g],
  // 이메일
  ["이메일", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  // 은행 이름·'계좌' 바로 뒤의 숫자(하이픈 있어도 없어도): 숫자 10~16자리
  ["계좌번호", new RegExp(`(?<=${BANK}\\s?(?:은행)?\\s?(?:계좌)?\\s?:?\\s?)(?:\\d[\\d-]{8,20}\\d)(?!\\d)`, "g")],
  // 하이픈으로 3덩어리 이상 나뉜 10~16자리 숫자 중 전화번호·날짜가 아닌 것(예: 123456-78-901234)
  ["계좌번호", /(?<![\d-])(?!0\d{1,2}-)\d{3,6}-\d{2,6}-\d{2,7}(?:-\d{1,4})?(?![\d-])/g],
  // 전화번호: 휴대폰(01x), 지역번호(02·0xx), +82
  ["전화번호", /(?<!\d)(?:\+82[-\s]?1[016789]|01[016789])[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/g],
  ["전화번호", /(?<!\d)0(?:2|[3-6][1-5])[-.\s]\d{3,4}[-.\s]\d{4}(?!\d)/g],
];

const digits = (s: string) => s.replace(/\D/g, "").length;

export function maskSensitive(input: string): MaskResult {
  let text = input;
  let count = 0;
  const kinds: Partial<Record<MaskKind, number>> = {};
  for (const [kind, re] of RULES) {
    text = text.replace(re, (m) => {
      if (kind === "계좌번호") {
        const n = digits(m);
        if (n < 10 || n > 16) return m;
        // 날짜처럼 보이면 계좌가 아님(2026-12-01-3 같은 경우 대비)
        if (/^(19|20)\d{2}-\d{1,2}-\d{1,2}/.test(m)) return m;
      }
      count++;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      return `[${kind}]`;
    });
  }
  return { text, count, kinds };
}

// 결과물 제출 규칙(B안 통합 P9). 화면·서버·테스트가 같이 쓴다(외부 호출 없음).
// - 마감은 날짜(due). 그날 23:59(Asia/Seoul)를 넘긴 제출 = 지각. 즉 다음 날 00:00:00(서울)부터 지각이고, 지각 분은 올림(최소 1분).
// - 제출 상태는 진행 상태(예정·진행 중·끝남)와 따로 본다: 미제출 / 제출 완료 / 지각 제출 / 마감 지남·미제출.
//   마감 안에 한 번이라도 냈으면 '제출 완료'(그 뒤 다시 낸 것은 이력으로만), 지각으로만 냈으면 '지각 제출'.
// - 링크는 https만, 2,000자 이하. 링크를 내도 진행 상태는 바꾸지 않는다.

export type SubmissionState = "not_submitted" | "submitted" | "late_submitted" | "overdue";
export const SUBMISSION_LABEL: Record<SubmissionState, string> = {
  not_submitted: "미제출",
  submitted: "제출 완료",
  late_submitted: "지각 제출",
  overdue: "마감 지남·미제출",
};
export const MAX_LINK_LENGTH = 2000;

// 마감이 끝나는 순간 = 마감 다음 날 00:00(서울, +09:00)
export function deadlineEnd(due: string): Date {
  const [y, m, d] = due.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1) - 9 * 3600_000);
}

export function lateMinutes(due: string | null, at: Date): number {
  if (!due) return 0;
  const over = at.getTime() - deadlineEnd(due).getTime();
  return over < 0 ? 0 : Math.max(1, Math.ceil(over / 60_000));
}

export type SubmissionRow = { submittedAt: string; lateMinutes: number };

export function submissionState(due: string | null, rows: SubmissionRow[], now: Date): SubmissionState {
  if (rows.some((r) => r.lateMinutes === 0)) return "submitted";
  if (rows.length) return "late_submitted";
  return due && now.getTime() >= deadlineEnd(due).getTime() ? "overdue" : "not_submitted";
}

// 링크 검사: https만, 2,000자 이하, 주소로 읽혀야 함. 문제가 있으면 이유를 돌려준다
export function checkLink(raw: string): { url: string } | { error: string } {
  const url = raw.trim();
  if (!url) return { error: "링크를 입력해 주세요." };
  if (url.length > MAX_LINK_LENGTH) return { error: `링크는 ${MAX_LINK_LENGTH.toLocaleString()}자까지예요.` };
  let u: URL;
  try { u = new URL(url); } catch { return { error: "https://로 시작하는 링크를 입력해 주세요." }; }
  if (u.protocol !== "https:" || !u.hostname || /\s/.test(url)) return { error: "https://로 시작하는 링크만 낼 수 있어요." };
  return { url };
}

export function lateText(min: number): string {
  if (min <= 0) return "정시";
  if (min < 60) return `${min}분 늦음`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 ${min % 60 ? `${min % 60}분 ` : ""}늦음`;
  return `${Math.floor(min / 1440)}일 ${Math.floor((min % 1440) / 60)}시간 늦음`;
}

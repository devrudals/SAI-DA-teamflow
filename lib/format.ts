// 날짜 표시 도우미. 서버·브라우저 결과가 같도록 시간대를 Asia/Seoul로 고정한다.

const dateFmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  weekday: "short",
});

const dateTimeFmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function parseDay(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+09:00`);
}

export function formatDate(ymd: string): string {
  return dateFmt.format(parseDay(ymd));
}

export function formatDateTime(iso: string): string {
  return dateTimeFmt.format(new Date(iso));
}

// 마감까지 남은 날(D-n). 마감 정보가 없으면 null.
export function dDay(due: string | null, today: string): string | null {
  if (!due) return null;
  const diff = Math.round((parseDay(due).getTime() - parseDay(today).getTime()) / 86_400_000);
  if (diff === 0) return "D-day";
  return diff > 0 ? `D-${diff}` : `D+${-diff}`;
}

export function daysUntil(due: string, today: string): number {
  return Math.round((parseDay(due).getTime() - parseDay(today).getTime()) / 86_400_000);
}

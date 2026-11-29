// 「나에게 보내기」 메시지 문구·알림 금지 시간 계산(외부 패키지·server-only 없이, 테스트용으로 분리)

export const TEXT_TEMPLATE_MAX = 200; // 텍스트 템플릿 text 최대 길이(카카오 공식 문서)

// 보낸 사람이 본인으로 표시되므로 앞에 "[사이:다]"를 붙인다. 200자를 넘으면 자른다.
export function buildText(title: string, body: string): string {
  const text = `[사이:다] ${title.trim()}\n${body.trim()}`;
  return text.length <= TEXT_TEMPLATE_MAX ? text : `${text.slice(0, TEXT_TEMPLATE_MAX - 1)}…`;
}

// 지금이 알림 금지 시간인지(Asia/Seoul 기준, 23시~9시처럼 자정을 넘는 구간 포함). from=to이면 하루 종일로 본다.
export function inQuietHours(from: number | null, to: number | null, now = new Date()): boolean {
  if (from === null || to === null) return false;
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", hour: "numeric", hourCycle: "h23" }).format(now));
  if (from === to) return true;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

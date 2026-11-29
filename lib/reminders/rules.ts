// 리마인드·참여 요청 규칙(외부 패키지·server-only 없음, 테스트용으로 분리). 값은 사용자가 정함(10단계).

export const PARTICIPATION_RULE = {
  minMessages: 10, // 대화 묶음 메시지 10개 이상
  minParticipants: 2, // 참여자 2명 이상
  perPersonPerDay: 1, // 사람당 하루 1회(DB 유니크 키 opinion_request:<날짜>로 지킴)
};
export const DEFAULT_QUIET_HOURS = { from: 23, to: 9 }; // 알림 금지 시간 기본값(설정에서 바꿀 수 있음)

export type SegMsg = { id: string; senderName: string; memberUserId: string | null; content: string };

// 질문·투표·결정이 오간 묶음인지: 분석 후보에 결정·미결정·쟁점이 있거나, 메시지에 물음표·투표가 있으면
export function hasDiscussion(messages: SegMsg[], candidateKinds: string[]): boolean {
  if (candidateKinds.some((k) => k === "decision" || k === "undecided" || k === "issue")) return true;
  return messages.some((m) => /[?？]|투표/.test(m.content));
}

// 참여 요청 받을 사람: 사람이 이름을 연결해 둔 팀원 중 이 묶음에 메시지가 0개인 사람.
// 이름이 연결되지 않은 팀원은 대화에 어떤 이름으로 나왔는지 알 수 없으므로 고르지 않는다(추측 금지).
export function participationTargets(
  messages: SegMsg[],
  candidateKinds: string[],
  mappedMembers: { userId: string; requestsEnabled: boolean }[],
): string[] {
  if (messages.length < PARTICIPATION_RULE.minMessages) return [];
  const speakers = new Set(messages.map((m) => m.senderName));
  if (speakers.size < PARTICIPATION_RULE.minParticipants) return [];
  if (!hasDiscussion(messages, candidateKinds)) return [];
  const spoke = new Set(messages.map((m) => m.memberUserId).filter(Boolean));
  return mappedMembers.filter((m) => m.requestsEnabled && !spoke.has(m.userId)).map((m) => m.userId);
}

// 실제로 쓸 알림 금지 시간: 꺼져 있으면 null, 값이 없으면 기본값 23~9시
export function effectiveQuietHours(enabled: boolean, from: number | null, to: number | null): { from: number; to: number } | null {
  if (!enabled) return null;
  if (from === null || to === null) return DEFAULT_QUIET_HOURS;
  return { from, to };
}

// Asia/Seoul 기준 날짜(YYYY-MM-DD)
export function kstDate(now = new Date(), addDays = 0): string {
  return new Date(now.getTime() + 9 * 3600_000 + addDays * 86_400_000).toISOString().slice(0, 10);
}

// 묶음의 한 줄 요약: 분석 후보(주제 → 결정·미결정·쟁점) 순으로, 없으면 사실(시간 범위)만
export function segmentSummary(candidates: { kind: string; text: string }[], firstAt: string, lastAt: string): string {
  const pick = ["topic", "undecided", "decision", "issue"].map((k) => candidates.find((c) => c.kind === k)).find(Boolean);
  if (pick) return pick.text.slice(0, 60);
  const f = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
  return `${f(firstAt)}~${f(lastAt).slice(-5)} 대화`;
}

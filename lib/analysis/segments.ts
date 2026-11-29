// 대화 묶음 나누기·LLM 요청 묶기(외부 패키지·server-only 없음, 테스트용으로 분리)

export type Msg = { id: string; sentAt: string; senderName: string; content: string; isSystem: boolean };
export type Segment = { id: string; messages: Msg[] };

export const GAP_MINUTES = 30; // 이 시간 이상 비면 다른 대화 묶음
export const MAX_SEGMENT_MESSAGES = 80; // 한 묶음이 너무 길면 나눔
export const MAX_BATCH_CHARS = 12_000; // 한 번의 LLM 요청에 넣는 대화 글자 수 상한
export const MAX_BATCHES_PER_RUN = 3; // 한 번 분석할 때 LLM 요청 횟수 상한(무료 한도 고려)
export const MAX_MESSAGE_CHARS = 500; // 메시지 하나가 길면 잘라서 보냄

// 시간순으로 정렬한 뒤 30분 이상 공백이면 새 묶음. 시스템 메시지는 분석에 넣지 않는다.
export function segmentMessages(messages: Msg[], gapMinutes = GAP_MINUTES, maxPerSegment = MAX_SEGMENT_MESSAGES): Segment[] {
  const sorted = messages.filter((m) => !m.isSystem).sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
  const segments: Segment[] = [];
  let cur: Msg[] = [];
  let prev: number | null = null;
  for (const m of sorted) {
    const t = new Date(m.sentAt).getTime();
    if (cur.length && (prev === null || t - prev >= gapMinutes * 60_000 || cur.length >= maxPerSegment)) {
      segments.push({ id: `s${segments.length + 1}`, messages: cur });
      cur = [];
    }
    cur.push(m);
    prev = t;
  }
  if (cur.length) segments.push({ id: `s${segments.length + 1}`, messages: cur });
  return segments;
}

const segmentChars = (s: Segment) => s.messages.reduce((n, m) => n + Math.min(m.content.length, MAX_MESSAGE_CHARS) + m.senderName.length + 30, 0);

// 글자 수 상한 안에서 묶음 여러 개를 한 요청에 넣는다. 상한을 넘는 묶음 수는 다음 실행으로 미룬다.
export function packBatches(segments: Segment[], maxChars = MAX_BATCH_CHARS, maxBatches = MAX_BATCHES_PER_RUN): { batches: Segment[][]; deferred: Segment[] } {
  const batches: Segment[][] = [];
  let cur: Segment[] = [];
  let size = 0;
  let i = 0;
  for (; i < segments.length; i++) {
    const s = segments[i];
    const c = segmentChars(s);
    if (cur.length && size + c > maxChars) {
      batches.push(cur);
      if (batches.length >= maxBatches) break;
      cur = [];
      size = 0;
    }
    cur.push(s);
    size += c;
  }
  if (cur.length && batches.length < maxBatches) {
    batches.push(cur);
    i = segments.length;
  }
  return { batches, deferred: segments.slice(i) };
}

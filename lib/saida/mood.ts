// 사이다의 기분(설계 §3.4): 실제 데이터로만 정한다. 누군가를 탓하는 슬픔·화남은 없다.
// 우선순위(위가 먼저):
// | 기분     | 조건                                           | 모습                    |
// |----------|------------------------------------------------|-------------------------|
// | cheer    | 오늘 마감인 내 업무가 1개 이상                  | 웃으며 엄지척(응원)      |
// | excited  | 팀 업무가 1개 이상 있고 모두 해결됨              | 신남(입 벌림·반짝이)     |
// | welcome  | 마지막 방문이 7일 이상 전                        | 손 흔들며 반가워함        |
// | sleepy   | 서울 시각 23시~새벽 5시                          | 눈이 반쯤 감김            |
// | calm     | 위에 해당 없음                                  | 기본 표정                 |
// 오늘 마감 응원이 밤늦은 시각보다 먼저다(마감이 있는 밤에는 졸린 얼굴보다 응원이 도움이 됨).

export type Mood = "cheer" | "excited" | "welcome" | "sleepy" | "calm";

export type MoodInput = {
  now: Date;
  myDueToday: number;
  teamTasks: number;
  teamOpenTasks: number;
  lastSeenAt: string | null; // 처음 방문이면 null(첫 만남 인사는 따로)
};

export const WELCOME_AFTER_DAYS = 7;

export function seoulHour(now: Date): number {
  return (now.getUTCHours() + 9) % 24;
}

export function moodFor(i: MoodInput): Mood {
  if (i.myDueToday > 0) return "cheer";
  if (i.teamTasks > 0 && i.teamOpenTasks === 0) return "excited";
  if (i.lastSeenAt && i.now.getTime() - new Date(i.lastSeenAt).getTime() >= WELCOME_AFTER_DAYS * 86_400_000) return "welcome";
  const h = seoulHour(i.now);
  if (h >= 23 || h < 5) return "sleepy";
  return "calm";
}

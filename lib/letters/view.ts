// 편지 초안을 화면이 받는 모양(서버 lib/letters/service.ts의 DraftView와 같은 필드). 외부 호출 없음.
export type LetterDraft = {
  id: string;
  original: string; // 보낸 사람에게만
  softened: string | null;
  changes: { from: string; to: string; reason: string }[];
  keptRequests: string[];
  warnings: string[];
  anonymous: boolean;
  toTeam: boolean;
  recipientNickname: string | null;
  status: string;
  risk: { flagged: boolean; reason: string | null; policy: { guidanceTitle: string; choices: { proceed: string; cancel: string } } | null };
};

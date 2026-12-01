// /demo 시연 재생(설계 §8.1)에 쓰는 저장해 둔 결과. AI를 부르지 않고 매번 같은 결과를 보여 준다(실제 사람·대화 아님).
// 편지 순화 결과는 tests/fixtures/ai/soften-samples.json의 '마감 지연' 예시(직접 쓴 예시 응답)와 같은 내용이다.
import type { LetterDraft } from "../letters/view.ts";

export const DEMO_LETTER_TEXT = "조사 자료 아직도 안 올렸어요? 내일까지 안 주면 저 발표 준비 못 해요.";

export const DEMO_LETTER: LetterDraft = {
  id: "demo-letter",
  original: DEMO_LETTER_TEXT,
  softened: "조사 자료가 아직 공유되지 않아 확인차 연락드려요. 발표 준비에 필요해서 내일까지 올려 주시면 정말 도움이 될 것 같아요.",
  changes: [{ from: "아직도 안 올렸어요?", to: "아직 공유되지 않아 확인차 연락드려요", reason: "비난처럼 들리는 질문을 상황 설명으로 바꿈" }],
  keptRequests: ["조사 자료 공유", "마감: 내일"],
  warnings: [],
  anonymous: true,
  toTeam: false,
  recipientNickname: "이도윤",
  status: "draft",
  risk: { flagged: false, reason: null, policy: null },
};

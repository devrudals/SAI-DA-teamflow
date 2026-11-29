// [보류 정책] 심각한 내용(괴롭힘 등) 처리 — 팀이 정책을 정하면 이 파일 한 곳만 바꾼다.
// 지금은 단계별 프롬프트에 적힌 기본 동작까지만: 순화안 대신 안내를 먼저 보여 주고, 보낸 사람이 고른다.
// (도움 기관 안내, 자동 차단, 신고 같은 추가 동작은 정책이 정해지기 전까지 넣지 않는다.)

export type RiskPolicy = {
  version: string;
  guidanceTitle: string;
  choices: { proceed: string; cancel: string };
  // 보낸 사람이 "그래도 다듬기"를 고르면 순화본을 보여 주고 보낼 수 있다(보낼 때 riskAcknowledged: true 필요)
  allowSendAfterAcknowledge: boolean;
};

export const RISK_POLICY: RiskPolicy = {
  version: "보류-기본동작-v1",
  guidanceTitle: "이 내용은 순화해서 전하기보다 다른 도움이 필요할 수 있어요",
  choices: { proceed: "그래도 다듬기", cancel: "보내지 않기" },
  allowSendAfterAcknowledge: true,
};

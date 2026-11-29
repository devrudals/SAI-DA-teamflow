// 2단계 가상 데이터. 실제 사람·대화가 아니다. 화면에는 항상 "예시 데이터" 표시와 함께 쓴다.
import type {
  ChatMessage,
  Decision,
  EvidenceRef,
  Member,
  Notice,
  Nudge,
  ReceivedLetter,
  SentLetter,
  SoftenResult,
  Task,
  UploadResult,
} from "./types";

// D-day 계산 기준일을 고정해 서버·브라우저 렌더 결과가 같게 한다.
export const MOCK_TODAY = "2026-11-28";

export const MOCK_TEAM = {
  id: "T-demo",
  name: "생성형AI 7조 (예시)",
  startDate: "2026-11-02",
  endDate: "2026-12-12",
  inviteLink: "https://example.invalid/join/demo-7jo",
};

export const MOCK_MEMBERS: Member[] = [
  { id: "m1", name: "김하늘", roles: ["leader", "member"], consentedAt: "2026-11-03T10:12:00+09:00", aliases: ["하늘"], isMe: true },
  { id: "m2", name: "박서준", roles: ["leader", "member"], consentedAt: "2026-11-03T10:20:00+09:00", aliases: ["서준", "박서준"] },
  { id: "m3", name: "이도윤", roles: ["member"], consentedAt: "2026-11-03T11:02:00+09:00", aliases: ["도윤"] },
  { id: "m4", name: "최유나", roles: ["member"], consentedAt: "2026-11-04T09:41:00+09:00", aliases: ["유나"] },
  { id: "m5", name: "정민재", roles: ["member"], consentedAt: "2026-11-04T21:15:00+09:00", aliases: ["민재"] },
];

export const ME = MOCK_MEMBERS[0];

const ev = (messageId: string, sentAt: string, sender: string, text: string): EvidenceRef => ({
  uploadId: "U-1127-01",
  messageId,
  sentAt,
  sender,
  text,
});

export const MOCK_LAST_ANALYSIS = {
  uploadId: "U-1127-01",
  analyzedAt: "2026-11-27T23:40:00+09:00",
  range: "11/20 ~ 11/27 대화",
};

export const MOCK_TASKS: Task[] = [
  {
    id: "TK-01",
    title: "설문조사 문항 초안 작성",
    assigneeId: "m1",
    due: "2026-11-30",
    status: "in_progress",
    evidence: [ev("M-0412", "2026-11-25T21:03:00+09:00", "서준", "설문 문항은 하늘이가 일요일까지 초안 써 주기로!")],
  },
  {
    id: "TK-02",
    title: "발표 자료 3~5장 (서비스 흐름)",
    assigneeId: "m1",
    due: "2026-12-03",
    dueComputed: true,
    status: "planned",
    evidence: [ev("M-0450", "2026-11-26T22:10:00+09:00", "유나", "흐름 파트는 하늘님이 다음 주 수요일까지 부탁드려요")],
  },
  {
    id: "TK-03",
    title: "경쟁 서비스 조사 정리",
    assigneeId: "m3",
    due: "2026-11-29",
    status: "in_progress",
    evidence: [ev("M-0398", "2026-11-24T20:31:00+09:00", "도윤", "유사 서비스 조사는 제가 토요일까지 정리할게요")],
  },
  {
    id: "TK-04",
    title: "프로토타입 화면 시안",
    assigneeId: "m4",
    due: null,
    status: "needs_check",
    evidence: [ev("M-0455", "2026-11-26T22:18:00+09:00", "유나", "시안은 제가 해 볼게요. 언제까지 할지는 다시 얘기해요")],
  },
  {
    id: "TK-05",
    title: "중간 보고서 참고문헌 정리",
    assigneeId: null,
    due: "2026-12-05",
    status: "needs_check",
    evidence: [ev("M-0470", "2026-11-27T19:02:00+09:00", "서준", "참고문헌 정리는 누가 할지 정해야 해요. 12월 5일 제출이에요")],
  },
  {
    id: "TK-06",
    title: "주제 선정 회의록 공유",
    assigneeId: "m2",
    due: "2026-11-21",
    status: "done",
    evidence: [ev("M-0301", "2026-11-21T18:40:00+09:00", "서준", "회의록 단톡방에 올렸어요")],
  },
  {
    id: "TK-07",
    title: "인터뷰 대상자 섭외",
    assigneeId: "m5",
    due: "2026-12-01",
    status: "planned",
    evidence: [ev("M-0461", "2026-11-26T22:40:00+09:00", "민재", "인터뷰는 제가 12/1까지 3명 섭외해 볼게요")],
  },
];

export const MOCK_DECISIONS: Decision[] = [
  {
    id: "D-01",
    kind: "decided",
    content: "서비스 이름은 '사이:다'로 확정",
    evidence: [ev("M-0420", "2026-11-25T21:30:00+09:00", "서준", "그럼 이름은 사이다로 가는 걸로!")],
  },
  {
    id: "D-02",
    kind: "decided",
    content: "정기 회의는 매주 화요일 저녁 8시 온라인",
    evidence: [ev("M-0431", "2026-11-25T21:44:00+09:00", "도윤", "화요일 8시 줌 좋아요")],
  },
  {
    id: "D-03",
    kind: "undecided",
    content: "설문 배포 채널 (에브리타임 vs 학과 단톡방)",
    evidence: [ev("M-0466", "2026-11-27T18:50:00+09:00", "유나", "설문은 어디에 뿌릴지 아직 못 정했죠?")],
  },
  {
    id: "D-04",
    kind: "undecided",
    content: "발표자 (1명 또는 2명)",
    evidence: [ev("M-0472", "2026-11-27T19:10:00+09:00", "민재", "발표는 한 명이 할지 둘이 나눌지 정해야 할 듯")],
  },
];

export const MOCK_NOTICES: Notice[] = [
  { id: "N-01", kind: "deadline", title: "마감 D-1: 경쟁 서비스 조사 정리", body: "11/29(토)까지 · 담당 이도윤", createdAt: "2026-11-28T09:00:00+09:00" },
  { id: "N-02", kind: "opinion_request", title: "전체 의견 요청: 설문 배포 채널", body: "에브리타임과 학과 단톡방 중 어디가 좋을지 의견을 남겨 주세요. (팀장 박서준)", createdAt: "2026-11-27T20:00:00+09:00" },
  { id: "N-03", kind: "notice", title: "화요일 회의 안건", body: "설문 문항 검토, 발표자 정하기", createdAt: "2026-11-27T19:30:00+09:00" },
];

// 본인(김하늘)에게만 보이는 개인 알림
export const MOCK_MY_NUDGES: Nudge[] = [
  {
    id: "NG-01",
    kind: "opinion_request",
    topic: "발표자 정하기",
    body: "(논의 후) 의견을 주세요! 어제 발표자를 1명으로 할지 2명으로 할지 이야기가 오갔어요.",
    createdAt: "2026-11-28T09:10:00+09:00",
    linkPath: "/team",
  },
  {
    id: "NG-02",
    kind: "deadline_reminder",
    topic: "설문조사 문항 초안 작성",
    body: "11/30(일) 마감인 내 업무예요.",
    createdAt: "2026-11-28T09:00:00+09:00",
    linkPath: "/home",
  },
];

export const MOCK_RECEIVED_LETTERS: ReceivedLetter[] = [
  {
    id: "L-R-01",
    softened:
      "회의 때 의견을 내 주셔서 고마워요. 다만 제 발언이 끝나기 전에 다음 이야기로 넘어갈 때가 있어서, 제 생각을 다 전하지 못한 적이 있어요. 다음 회의부터는 한 사람이 말을 마칠 때까지 기다려 주시면 좋겠어요.",
    toTeam: false,
    senderLabel: "익명",
    receivedAt: "2026-11-26T23:05:00+09:00",
  },
  {
    id: "L-R-02",
    softened:
      "요즘 각자 바쁜 것 같아요. 마감이 가까운 업무가 몇 개 있으니, 진행이 어려운 부분이 있으면 화요일 회의 전까지 단톡방에 한 줄씩 공유해 주시면 좋겠어요.",
    toTeam: true,
    senderLabel: "박서준",
    receivedAt: "2026-11-25T22:30:00+09:00",
  },
];

export const MOCK_SENT_LETTERS: SentLetter[] = [
  {
    id: "L-S-01",
    original: "시안 언제 나와요? 계속 미뤄지니까 다른 사람들도 일을 못 하잖아요.",
    softened:
      "프로토타입 시안 일정이 궁금해요. 시안이 나와야 다음 작업을 시작할 수 있어서, 예상 완료일을 알려 주시면 일정을 맞추는 데 도움이 될 것 같아요.",
    recipientLabel: "최유나",
    anonymous: true,
    sentAt: "2026-11-27T22:12:00+09:00",
  },
];

export const MOCK_UPLOAD_RESULT: UploadResult = {
  uploadId: "U-1128-01",
  fileName: "(예시) KakaoTalk_7조_대화.txt",
  totalLines: 312,
  newMessages: 184,
  duplicates: 117,
  parseFailures: 3,
  uploadedAt: "2026-11-28T14:20:00+09:00",
  chatNames: [
    { name: "하늘", memberId: "m1" },
    { name: "서준", memberId: "m2" },
    { name: "도윤", memberId: "m3" },
    { name: "유나", memberId: "m4" },
    { name: "민재", memberId: "m5" },
    { name: "익명의 튜브", memberId: null },
  ],
  candidates: [
    {
      id: "X-01",
      kind: "task",
      summary: "설문 결과 시각화",
      detail: [
        { label: "담당자", value: "정민재" },
        { label: "마감", value: "2026-12-04", computed: true },
      ],
      evidence: [
        { uploadId: "U-1128-01", messageId: "M-0501", sentAt: "2026-11-28T13:02:00+09:00", sender: "민재", text: "설문 결과 그래프는 제가 다음 주 목요일까지 만들게요" },
      ],
    },
    {
      id: "X-02",
      kind: "decision",
      summary: "설문 배포 채널은 에브리타임으로 결정",
      detail: [],
      evidence: [
        { uploadId: "U-1128-01", messageId: "M-0507", sentAt: "2026-11-28T13:15:00+09:00", sender: "서준", text: "그럼 설문은 에타에 올리는 걸로 할게요" },
        { uploadId: "U-1128-01", messageId: "M-0508", sentAt: "2026-11-28T13:16:00+09:00", sender: "유나", text: "좋아요 에타로!" },
      ],
    },
    {
      id: "X-03",
      kind: "change",
      summary: "기존 업무 변경 제안: 프로토타입 화면 시안 마감",
      detail: [
        { label: "변경 전", value: "마감 정보 없음" },
        { label: "변경 후", value: "2026-12-02" },
      ],
      evidence: [
        { uploadId: "U-1128-01", messageId: "M-0512", sentAt: "2026-11-28T13:30:00+09:00", sender: "유나", text: "시안은 12월 2일까지 올릴게요" },
      ],
    },
    {
      id: "X-04",
      kind: "task",
      summary: "인터뷰 질문지 작성",
      detail: [
        { label: "담당자", value: null },
        { label: "마감", value: null },
      ],
      evidence: [
        { uploadId: "U-1128-01", messageId: "M-0519", sentAt: "2026-11-28T13:41:00+09:00", sender: "도윤", text: "인터뷰 질문지도 누가 만들어야 할 것 같아요" },
      ],
    },
  ],
};

export const MOCK_CHAT_INTRO: ChatMessage[] = [
  {
    id: "C-01",
    role: "saida",
    text: "안녕하세요, 사이다예요. 팀플 상황을 물어보거나, 직접 하기 어려운 말을 털어놓아 보세요. (예시 데이터 모드라 미리 준비된 답만 드려요.)",
  },
];

export const MOCK_CHAT_REPLY: ChatMessage = {
  id: "C-reply",
  role: "saida",
  text: "(예시 답변) 이번 주 마감인 내 업무는 '설문조사 문항 초안 작성'(11/30)이에요. '발표 자료 3~5장'은 12/3 마감인데, 대화의 '다음 주 수요일'을 계산한 날짜라 확인이 필요해요.",
  citations: ["TK-01", "TK-02", "M-0412", "M-0450"],
};

// /demo 편지 쓰기용: 미리 만든 예시 결과(실제 AI 결과 아님). 실제 편지 화면은 항상 실제 AI 결과만 보여 준다.
// 9단계 샘플 문장 5개 + 보류 정책 시연용 1개. 순화 결과는 사람이 미리 쓴 예시다(실제 AI 결과 아님).
export const MOCK_LETTER_SAMPLES: { label: string; text: string; result: SoftenResult }[] = [
  {
    label: "마감 지연",
    text: "조사 자료 아직도 안 올렸어요? 내일까지 안 주면 저 발표 준비 못 해요.",
    result: {
      softened:
        "조사 자료가 아직 공유되지 않아 확인차 연락드려요. 발표 준비에 필요해서, 내일(11/29)까지 올려 주시면 정말 도움이 될 것 같아요.",
      changes: [
        { from: "아직도 안 올렸어요?", to: "아직 공유되지 않아 확인차 연락드려요", reason: "비난처럼 들릴 수 있는 표현을 상황 설명으로 바꿨어요" },
        { from: "안 주면 저 발표 준비 못 해요", to: "발표 준비에 필요해서 … 도움이 될 것 같아요", reason: "압박 대신 필요한 이유와 요청으로 바꿨어요" },
      ],
      keptRequests: ["조사 자료 공유", "마감: 내일(11/29)"],
      riskFlag: { flagged: false, reason: null },
    },
  },
  {
    label: "회의 불참",
    text: "왜 맨날 회의 빠져요? 말도 없이 안 오면 우리가 다 기다려야 하잖아요.",
    result: {
      softened:
        "최근 회의에 함께하지 못한 날이 있었는데, 미리 알려 주지 않으면 시작을 기다리게 돼요. 참석이 어려운 날은 회의 전에 단톡방에 한 줄만 남겨 주실 수 있을까요?",
      changes: [
        { from: "왜 맨날 회의 빠져요?", to: "최근 회의에 함께하지 못한 날이 있었는데", reason: "'맨날' 같은 단정을 관찰한 사실로 바꿨어요" },
        { from: "우리가 다 기다려야 하잖아요", to: "시작을 기다리게 돼요", reason: "감정적 표현을 영향 설명으로 바꿨어요" },
      ],
      keptRequests: ["불참 시 회의 전에 미리 알리기"],
      riskFlag: { flagged: false, reason: null },
    },
  },
  {
    label: "역할 불균형",
    text: "저만 일 너무 많은 거 아니에요? 자료조사, 발표, 보고서 다 제가 하고 있어요.",
    result: {
      softened:
        "지금 제가 자료조사·발표·보고서를 함께 맡고 있어서 일정이 빠듯해요. 화요일 회의에서 역할을 한 번 다시 나눠 보면 좋겠어요.",
      changes: [
        { from: "저만 일 너무 많은 거 아니에요?", to: "일정이 빠듯해요", reason: "상대를 탓하는 질문을 내 상황 설명으로 바꿨어요" },
      ],
      keptRequests: ["역할 재분배 논의", "맡고 있는 일: 자료조사·발표·보고서"],
      riskFlag: { flagged: false, reason: null },
    },
  },
  {
    label: "말투",
    text: "단톡에서 말투가 너무 공격적이에요. 그렇게 말하면 아무도 의견 못 내요.",
    result: {
      softened:
        "단톡방에서 짧게 답이 올 때 조금 날카롭게 느껴질 때가 있었어요. 의견을 편하게 낼 수 있도록 조금만 부드럽게 말해 주시면 좋겠어요.",
      changes: [
        { from: "말투가 너무 공격적이에요", to: "조금 날카롭게 느껴질 때가 있었어요", reason: "상대를 규정하는 표현을 내가 느낀 점으로 바꿨어요" },
        { from: "아무도 의견 못 내요", to: "의견을 편하게 낼 수 있도록", reason: "단정을 바라는 점으로 바꿨어요" },
      ],
      keptRequests: ["단톡방에서 부드럽게 말해 주기"],
      riskFlag: { flagged: false, reason: null },
    },
  },
  {
    label: "팀 전체에게",
    text: "다들 단톡 답장 좀 빨리 해 주세요. 하루 지나서 답하면 일정 다 꼬여요.",
    result: {
      softened:
        "단톡방 답장이 늦어지면 일정 조율이 어려워질 때가 있어요. 확인이 필요한 메시지에는 가능하면 그날 안에 짧게라도 답해 주시면 좋겠어요.",
      changes: [
        { from: "좀 빨리 해 주세요", to: "가능하면 그날 안에 짧게라도 답해 주시면", reason: "막연한 재촉을 구체적인 요청으로 바꿨어요" },
        { from: "일정 다 꼬여요", to: "일정 조율이 어려워질 때가 있어요", reason: "과장된 표현을 줄였어요" },
      ],
      keptRequests: ["확인이 필요한 메시지에 당일 답장"],
      riskFlag: { flagged: false, reason: null },
    },
  },
  {
    label: "(보류 정책 시연) 심각한 내용",
    text: "(예시) 단톡방 밖에서 계속 저를 따로 불러 모욕적인 말을 해요.",
    result: {
      softened: "단톡방 밖에서 따로 이야기할 때 제가 모욕적으로 느낀 말을 여러 번 들었어요. 그런 말은 멈춰 주셨으면 해요.",
      changes: [{ from: "계속 저를 따로 불러", to: "따로 이야기할 때 … 여러 번", reason: "사실은 유지하고 표현만 정리했어요" }],
      keptRequests: ["모욕적인 말 멈추기"],
      riskFlag: { flagged: true, reason: "괴롭힘으로 볼 수 있는 내용이 포함되어 있어요." },
    },
  },
];

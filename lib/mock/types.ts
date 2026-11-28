// 2단계 화면용 타입. 3단계 이후 schemas/의 Zod 스키마로 옮긴다.

export type MemberRole = "leader" | "member";

export type Member = {
  id: string;
  name: string;
  roles: MemberRole[];
  consentedAt: string | null; // 대화 분석 동의 시각, 미동의면 null
  aliases: string[]; // 대화 속 이름
  isMe?: boolean;
};

export type TaskStatus = "planned" | "in_progress" | "done" | "needs_check";

export type Task = {
  id: string;
  title: string;
  assigneeId: string | null; // null = 담당자 확인 필요
  due: string | null; // YYYY-MM-DD, null = 마감 정보 없음
  dueComputed?: boolean; // "다음 주까지" 같은 상대 날짜를 계산한 값
  status: TaskStatus;
  evidence: EvidenceRef[];
};

export type EvidenceRef = {
  uploadId: string;
  messageId: string;
  sentAt: string; // ISO
  sender: string;
  text: string;
};

export type Decision = {
  id: string;
  content: string;
  kind: "decided" | "undecided";
  evidence: EvidenceRef[];
};

export type NoticeKind = "notice" | "deadline" | "opinion_request";

export type Notice = {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  createdAt: string;
};

export type Nudge = {
  id: string;
  kind: "opinion_request" | "deadline_reminder";
  topic: string;
  body: string;
  createdAt: string;
  linkPath: string;
};

export type ReceivedLetter = {
  id: string;
  softened: string;
  toTeam: boolean;
  senderLabel: string; // "익명" 또는 실명(보낸 사람이 실명을 골랐을 때만)
  receivedAt: string;
};

export type SentLetter = {
  id: string;
  original: string; // 보낸 사람만 볼 수 있음
  softened: string;
  recipientLabel: string;
  anonymous: boolean;
  sentAt: string;
};

export type LetterChange = { from: string; to: string; reason: string };

export type SoftenResult = {
  softened: string;
  changes: LetterChange[];
  keptRequests: string[];
  riskFlag: { flagged: boolean; reason: string | null };
};

export type ExtractionKind = "topic" | "issue" | "decision" | "undecided" | "task" | "change";

export type ExtractionCandidate = {
  id: string;
  kind: ExtractionKind;
  summary: string;
  detail: { label: string; value: string | null; computed?: boolean }[];
  evidence: EvidenceRef[];
};

export type UploadResult = {
  uploadId: string;
  fileName: string;
  totalLines: number;
  newMessages: number;
  duplicates: number;
  parseFailures: number;
  uploadedAt: string;
  chatNames: { name: string; memberId: string | null }[];
  candidates: ExtractionCandidate[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "saida";
  text: string;
  citations?: string[];
  attachment?: string;
};

// 14- 리디자인: 팀 현황(주제별 흐름)의 데이터 모양. 정식 화면·/demo·서버 API가 같은 타입을 쓴다.
// R3 스키마(topics·clarifications·change_log, tasks·decisions에 더한 열)를 기준으로 미리 정의했다.
// 외부 호출·server-only 없음(테스트에서 바로 불러 씀).

export type TaskStatus = "planned" | "in_progress" | "done" | "needs_check";
export type Origin = "ai" | "human";
export type PersonRef = { userId: string; name: string };

// 근거 메시지(팀 대화 기록 속 한 줄)
export type EvidenceMsg = { messageId: string; sentAt: string; sender: string; text: string };

// 누가 만들고 고쳤는지. 'AI 정리' 표시는 AI가 만들고 사람이 아직 고치지 않은 항목에만 붙는다.
export type Provenance = {
  origin: Origin;
  uploadId: string | null; // 어느 파일 분석에서 나왔는지(사람이 직접 만든 것은 null)
  editedBy: PersonRef | null;
  editedAt: string | null;
  approvedBy?: PersonRef | null; // P8: AI 후보를 사람이 확인해 반영했으면 그 사람(그때는 'AI 정리' 표시를 붙이지 않음)
};

// 주제 한 장 = 논의 → 쟁점(미결정) → 결정 → 다음 할 일
export type TopicNote = { id: string; content: string; at: string; evidence: EvidenceMsg[] };
export type Topic = Provenance & {
  id: string;
  title: string;
  discussion: string; // 논의 흐름 요약
  notes?: TopicNote[]; // 논의 흐름 하나하나(노선도의 ● 역). 없으면 discussion 한 줄을 역 하나로
  evidence: EvidenceMsg[];
  createdAt: string;
};

export type BoardTask = Provenance & {
  id: string;
  topicId: string | null;
  title: string;
  assignee: PersonRef | null; // null = 담당자 확인 필요
  assigneeAlias?: string | null; // 담당으로 나온 대화 속 이름(아직 팀원과 연결 안 됨). 사람이 연결하면 담당자가 채워짐
  assignedBy: PersonRef | null; // 대화 밖에서 사람이 담당을 정했을 때 누가 정했는지
  due: string | null; // YYYY-MM-DD
  dueComputed: boolean; // "다음 주까지" 같은 상대 날짜를 계산한 값
  status: TaskStatus;
  evidence: EvidenceMsg[];
  doneEvidence: EvidenceMsg[]; // '해결됨'의 근거(담당자 본인의 완료 표현 또는 결과물 공유)
  requirements?: string | null; // 수행 조건(P8, 대화에 나온 것을 승인해 반영)
  submission?: { state: import("./submission").SubmissionState; count: number; latestAt: string | null }; // 결과물 제출 상태(P9, 진행 상태와 따로)
  createdAt: string;
};

export type BoardDecision = Provenance & {
  id: string;
  topicId: string | null;
  content: string;
  kind: "decided" | "undecided"; // undecided = 쟁점
  evidence: EvidenceMsg[];
  createdAt: string;
  supersedesId?: string | null; // 바뀐 결정이면 바뀌기 전 결정 ID(노선도의 ◇)
};

// 확인 필요: 담당자·마감이 대화에 없거나 서로 충돌할 때. 업로드 1건당 처음 5개만 사이다가 대화로 묻는다.
export const MAX_CHAT_CLARIFICATIONS = 5;
export type Clarification = {
  id: string;
  uploadId: string | null;
  taskId: string;
  taskTitle: string;
  field: "assignee" | "due" | "done";
  reason: "missing" | "conflict" | "unknown_name" | "vague_done";
  options: { value: string; label: string }[]; // 팀원 칩(userId) 또는 대화에 나온 마감 후보(YYYY-MM-DD)
  evidence: EvidenceMsg[];
  askInChat: boolean;
  status: "open" | "answered" | "dismissed";
  answeredBy: PersonRef | null;
  answeredAt: string | null;
};

// 바뀐 기록: 항목 하나 되돌리기, 이번 파일 전체 되돌리기에 쓴다. 되돌리기 자체도 기록한다.
export type ChangeLogEntry = {
  id: string;
  uploadId: string | null;
  entity: "topic" | "task" | "decision";
  entityId: string;
  action: "create" | "update" | "revert" | "revert_upload";
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  actor: PersonRef | null; // null = AI 자동 반영
  createdAt: string;
};

export type BoardNotice = { id: string; kind: "notice" | "deadline" | "opinion_request"; title: string; body: string; author: string; createdAt: string };
export type BoardMember = { userId: string; name: string | null; role: "leader" | "member"; isMe: boolean; consented: boolean };

// P4: 프로젝트 기간(팀 시작일~종료일, 없으면 null = 정보 없음)
export type BoardPeriod = { start: string | null; end: string | null };
// P4: 바뀐 결정 확인(설계 §6.7). 팀에는 개수만, 누가 눌렀는지는 본인 것(mine)만.
export type DecisionAck = { total: number; acked: number; mine: boolean };
// P4: 대화 속 자료(링크·파일 이름). 파일 자체는 저장하지 않고 대화에 나온 글자만 모은다(설계 §6.6).
export type Resource = { id: string; kind: "link" | "file"; label: string; url: string | null; messageId: string; sentAt: string; sender: string };

// 팀 현황 한 번에 받기(팀원 모두가 보는 정보만. 개인 요청·리마인드·편지는 넣지 않는다)
export type Board = {
  teamId: string;
  teamName: string;
  myRole: "leader" | "member";
  lastUploadAt: string | null;
  members: BoardMember[];
  topics: Topic[];
  tasks: BoardTask[];
  decisions: BoardDecision[];
  clarifications: Clarification[];
  notices: BoardNotice[];
  period?: BoardPeriod;
  // 바뀐 곳 강조(설계 §6.2): 기준 시각(내 마지막 방문, 본인에게만) 이후 다른 사람·AI가 만들거나 바꾼 항목 "entity:id"
  since?: string | null;
  changed?: string[];
  acks?: Record<string, DecisionAck>; // 바뀐 결정(supersedesId 있음)만
  resources?: Resource[];
  unlinkedNames?: string[]; // 대화에 나왔지만 팀원과 연결 안 된 이름(메시지 수는 넣지 않음)
  runs?: { id: string; kind: "regroup" | "reanalyze"; createdAt: string; summary: Record<string, number> }[]; // 되돌릴 수 있는 최근 정리 실행
  uploads?: { id: string; createdAt: string; format: string; messages: number }[]; // 다시 정리할 수 있는 업로드(되돌리지 않은 것)
  pending?: number; // 반영 대기(승인 전 후보·변경 제안) 개수. 승인 전 후보 자체는 현황에 넣지 않는다
  // 참여 기록(P10, 행동 기준만): 팀원(낸 사람)마다 결과물을 낸 업무 수. 대화 수·발언량은 세지 않고 점수·순위도 없다
  participation?: Record<string, { onTime: number; late: number }>;
  myAcks?: number; // 내가 [확인했어요]를 누른 바뀐 결정 수(본인에게만)
};

// ── 계산 함수(저장하지 않고 매번 계산) ──

export const isAiSummary = (p: Provenance) => p.origin === "ai" && p.editedBy === null && !p.approvedBy;

export function daysUntil(due: string, today: string) {
  return Math.round((Date.parse(`${due}T00:00:00+09:00`) - Date.parse(`${today}T00:00:00+09:00`)) / 86_400_000);
}

// 이번 주 할 일: 끝나지 않은 업무 중 7일 안 마감(지난 마감 포함) 또는 확인 필요. 마감 순, 마감 없는 것은 뒤로.
export function weekTodo(tasks: BoardTask[], today: string) {
  return tasks
    .filter((t) => t.status !== "done" && ((t.due !== null && daysUntil(t.due, today) <= 7) || t.status === "needs_check" || t.assignee === null))
    .sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title));
}

// 주제가 '해결됨'인지: 남은 쟁점이 없고, 딸린 업무가 모두 끝났고, 딸린 항목이 하나 이상 있을 때
export function topicResolved(topicId: string, tasks: BoardTask[], decisions: BoardDecision[]) {
  const ts = tasks.filter((t) => t.topicId === topicId);
  const ds = decisions.filter((d) => d.topicId === topicId);
  if (ts.length + ds.length === 0) return false;
  return ds.every((d) => d.kind === "decided") && ts.every((t) => t.status === "done");
}

export type TopicGroup = { topic: Topic | null; tasks: BoardTask[]; decisions: BoardDecision[]; resolved: boolean };

// 주제별로 묶기. 주제가 없는 예전 항목은 맨 끝 '주제 없음' 묶음(topic=null)으로 모은다. 해결된 주제는 아래로.
export function groupByTopic(board: Pick<Board, "topics" | "tasks" | "decisions">): TopicGroup[] {
  const groups: TopicGroup[] = board.topics.map((topic) => ({
    topic,
    tasks: board.tasks.filter((t) => t.topicId === topic.id),
    decisions: board.decisions.filter((d) => d.topicId === topic.id),
    resolved: topicResolved(topic.id, board.tasks, board.decisions),
  }));
  const known = new Set(board.topics.map((t) => t.id));
  const loose = { tasks: board.tasks.filter((t) => !t.topicId || !known.has(t.topicId)), decisions: board.decisions.filter((d) => !d.topicId || !known.has(d.topicId)) };
  groups.sort((a, b) => Number(a.resolved) - Number(b.resolved));
  if (loose.tasks.length + loose.decisions.length) groups.push({ topic: null, ...loose, resolved: false });
  return groups;
}

export const boardIsEmpty = (b: Pick<Board, "topics" | "tasks" | "decisions" | "notices">) => b.topics.length + b.tasks.length + b.decisions.length + b.notices.length === 0;

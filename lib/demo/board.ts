// /demo(읽기 전용) 고정 데이터: 14- 리디자인 타입(lib/model/board.ts)으로 만든 가상 팀.
// 실제 사람·대화가 아니다. 화면은 정식 화면과 같은 부품을 쓰고, 저장·발송은 잠근다.
import type { Board, BoardDecision, BoardTask, EvidenceMsg, PersonRef, Topic } from "../model/board.ts";
import type { MyNudge } from "../saida/brief.ts";
import { extractResources } from "../model/team-view.ts";

export const DEMO_TODAY = "2026-11-28";
export const DEMO_ME_ID = "m1";
export const DEMO_UPLOAD = "U-1127-01";

const P: Record<string, PersonRef> = {
  m1: { userId: "m1", name: "김하늘" },
  m2: { userId: "m2", name: "박서준" },
  m3: { userId: "m3", name: "이도윤" },
  m4: { userId: "m4", name: "최유나" },
  m5: { userId: "m5", name: "정민재" },
};
export const DEMO_ME = P.m1;

const ev = (messageId: string, sentAt: string, sender: string, text: string): EvidenceMsg => ({ messageId, sentAt: `${sentAt}+09:00`, sender, text });
const ai = { origin: "ai" as const, uploadId: DEMO_UPLOAD, editedBy: null, editedAt: null };
const at = "2026-11-27T23:40:00+09:00";

const topics: Topic[] = [
  { ...ai, id: "P-survey", title: "설문조사", discussion: "설문 문항 초안은 정했고, 어디에 배포할지가 남았어요.", evidence: [ev("M-0412", "2026-11-25T21:03:00", "서준", "설문 문항은 하늘이가 일요일까지 초안 써 주기로!"), ev("M-0466", "2026-11-27T18:50:00", "유나", "설문은 어디에 뿌릴지 아직 못 정했죠?")], createdAt: at },
  { ...ai, id: "P-present", title: "발표 준비", discussion: "발표 자료 역할을 나눴고, 발표자를 몇 명으로 할지 이야기 중이에요.", evidence: [ev("M-0450", "2026-11-26T22:10:00", "유나", "흐름 파트는 하늘님이 다음 주 수요일까지 부탁드려요"), ev("M-0472", "2026-11-27T19:10:00", "민재", "발표는 한 명이 할지 둘이 나눌지 정해야 할 듯")], createdAt: at },
  { ...ai, id: "P-research", title: "조사·인터뷰", discussion: "경쟁 서비스 조사와 인터뷰 섭외를 나눠 맡았어요. 참고문헌 담당은 아직이에요.", evidence: [ev("M-0398", "2026-11-24T20:31:00", "도윤", "유사 서비스 조사는 제가 토요일까지 정리할게요"), ev("M-0470", "2026-11-27T19:02:00", "서준", "참고문헌 정리는 누가 할지 정해야 해요. 12월 5일 제출이에요")], createdAt: at },
  { ...ai, id: "P-kickoff", title: "서비스 이름·회의 방식", discussion: "서비스 이름과 정기 회의 시간을 정했어요.", evidence: [ev("M-0420", "2026-11-25T21:30:00", "서준", "그럼 이름은 사이다로 가는 걸로!")], createdAt: at },
];

// 논의 흐름(노선도의 ● 역)
topics[0].notes = [
  { id: "NT-s1", content: "설문 문항 초안은 하늘이 쓰기로 함", at: "2026-11-25T21:03:00+09:00", evidence: [topics[0].evidence[0]] },
  { id: "NT-s2", content: "배포 채널을 두고 의견이 갈림", at: "2026-11-27T18:50:00+09:00", evidence: [topics[0].evidence[1]] },
];
topics[1].notes = [
  { id: "NT-p1", content: "발표 자료 역할을 나눔", at: "2026-11-26T22:10:00+09:00", evidence: [topics[1].evidence[0]] },
  { id: "NT-p2", content: "발표자를 몇 명으로 할지 이야기 중", at: "2026-11-27T19:10:00+09:00", evidence: [topics[1].evidence[1]] },
];

const tasks: BoardTask[] = [
  { ...ai, id: "TK-01", topicId: "P-survey", title: "설문조사 문항 초안 작성", assignee: P.m1, assignedBy: null, due: "2026-11-30", dueComputed: false, status: "in_progress", requirements: "구글 폼 10문항 이내, 배경·경험·개선점 포함", submission: { state: "not_submitted", count: 0, latestAt: null }, evidence: [topics[0].evidence[0]], doneEvidence: [], createdAt: at },
  { ...ai, id: "TK-02", topicId: "P-present", title: "발표 자료 3~5장 (서비스 흐름)", assignee: P.m1, assignedBy: null, due: "2026-12-03", dueComputed: true, status: "planned", requirements: "시연 흐름 4장 이상, 화면 캡처 포함", submission: { state: "not_submitted", count: 0, latestAt: null }, evidence: [topics[1].evidence[0]], doneEvidence: [], createdAt: at },
  { ...ai, id: "TK-04", topicId: "P-present", title: "프로토타입 화면 시안", assignee: P.m4, assignedBy: null, due: null, dueComputed: false, status: "needs_check", evidence: [ev("M-0455", "2026-11-26T22:18:00", "유나", "시안은 제가 해 볼게요. 언제까지 할지는 다시 얘기해요")], doneEvidence: [], createdAt: at },
  { ...ai, editedBy: P.m3, editedAt: "2026-11-28T08:30:00+09:00", id: "TK-03", topicId: "P-research", title: "경쟁 서비스 조사 정리", assignee: P.m3, assignedBy: null, due: "2026-11-29", dueComputed: false, status: "in_progress", requirements: "유사 서비스 3종 비교표 정리", submission: { state: "late_submitted", count: 1, latestAt: "2026-11-30T00:18:00+09:00" }, evidence: [topics[2].evidence[0]], doneEvidence: [], createdAt: at },
  { ...ai, id: "TK-07", topicId: "P-research", title: "인터뷰 대상자 섭외", assignee: P.m5, assignedBy: null, due: "2026-12-01", dueComputed: false, status: "planned", evidence: [ev("M-0461", "2026-11-26T22:40:00", "민재", "인터뷰는 제가 12/1까지 3명 섭외해 볼게요")], doneEvidence: [], createdAt: at },
  { ...ai, id: "TK-05", topicId: "P-research", title: "중간 보고서 참고문헌 정리", assignee: null, assignedBy: null, due: "2026-12-05", dueComputed: false, status: "needs_check", evidence: [topics[2].evidence[1]], doneEvidence: [], createdAt: at },
  { ...ai, id: "TK-06", topicId: "P-kickoff", title: "주제 선정 회의록 공유", assignee: P.m2, assignedBy: null, due: "2026-11-21", dueComputed: false, status: "done", requirements: "결정 사항·역할 분담 요약", submission: { state: "submitted", count: 1, latestAt: "2026-11-21T18:40:00+09:00" }, evidence: [ev("M-0298", "2026-11-21T17:55:00", "서준", "회의록은 제가 정리해서 올릴게요")], doneEvidence: [ev("M-0301", "2026-11-21T18:40:00", "서준", "회의록 단톡방에 올렸어요")], createdAt: at },
];

const decisions: BoardDecision[] = [
  { ...ai, id: "D-03", topicId: "P-survey", kind: "undecided", content: "설문 배포 채널 (에브리타임 vs 학과 단톡방)", evidence: [topics[0].evidence[1]], createdAt: at },
  { ...ai, id: "D-04", topicId: "P-present", kind: "undecided", content: "발표자 (1명 또는 2명)", evidence: [topics[1].evidence[1]], createdAt: at },
  { ...ai, id: "D-01", topicId: "P-kickoff", kind: "decided", content: "서비스 이름은 '사이:다'로 확정", evidence: [topics[3].evidence[0]], createdAt: at },
  { ...ai, id: "D-02", topicId: "P-kickoff", kind: "decided", content: "정기 회의는 매주 화요일 저녁 8시 온라인", evidence: [ev("M-0431", "2026-11-25T21:44:00", "도윤", "화요일 8시 줌 좋아요")], createdAt: at },
  { ...ai, id: "D-05", topicId: "P-kickoff", kind: "decided", supersedesId: "D-02", content: "정기 회의를 수요일 저녁 9시로 옮김", evidence: [ev("M-0468", "2026-11-27T18:58:00", "서준", "화요일은 다들 수업이 늦게 끝나서 수요일 9시로 옮겨요")], createdAt: at },
];

const memberOptions = Object.values(P).map((p) => ({ value: p.userId, label: p.name }));

// 대화 속 자료(설계 §6.6): 예시 대화에 나온 링크·파일 이름(주소는 예시용 example.com)
const resourceMsgs = [
  { id: "M-0467", sentAt: "2026-11-27T18:52:00+09:00", sender: "하늘", text: "설문 문항 초안 올려요. 파일: 48KB 설문문항_초안.docx" },
  { id: "M-0471", sentAt: "2026-11-27T19:04:00+09:00", sender: "도윤", text: "조사 중간본은 여기 둘게요 https://docs.example.com/saida-compare" },
  { id: "M-0301", sentAt: "2026-11-21T18:40:00+09:00", sender: "서준", text: "회의록 단톡방에 올렸어요 파일: 1.2MB 주제선정_회의록.pdf" },
];

export const DEMO_BOARD: Board = {
  teamId: "T-demo",
  teamName: "생성형AI 7조 (예시)",
  myRole: "leader",
  lastUploadAt: at,
  members: Object.values(P).map((p, i) => ({ userId: p.userId, name: p.name, role: i < 2 ? "leader" : "member", isMe: p.userId === DEMO_ME_ID, consented: true })),
  topics,
  tasks,
  decisions,
  clarifications: [
    { id: "C-1", uploadId: DEMO_UPLOAD, taskId: "TK-05", taskTitle: "중간 보고서 참고문헌 정리", field: "assignee", reason: "missing", options: memberOptions, evidence: [topics[2].evidence[1]], askInChat: true, status: "open", answeredBy: null, answeredAt: null },
    { id: "C-2", uploadId: DEMO_UPLOAD, taskId: "TK-04", taskTitle: "프로토타입 화면 시안", field: "due", reason: "missing", options: [], evidence: [tasks[2].evidence[0]], askInChat: true, status: "open", answeredBy: null, answeredAt: null },
  ],
  notices: [
    { id: "N-01", kind: "deadline", title: "마감 D-1: 경쟁 서비스 조사 정리", body: "11/29(토)까지, 담당 이도윤", author: "사이다", createdAt: "2026-11-28T09:00:00+09:00" },
    { id: "N-02", kind: "opinion_request", title: "전체 의견 요청: 설문 배포 채널", body: "에브리타임과 학과 단톡방 중 어디가 좋을지 의견을 남겨 주세요.", author: "박서준", createdAt: "2026-11-27T20:00:00+09:00" },
    { id: "N-03", kind: "notice", title: "화요일 회의 안건", body: "설문 문항 검토, 발표자 정하기", author: "박서준", createdAt: "2026-11-27T19:30:00+09:00" },
  ],
  period: { start: "2026-11-02", end: "2026-12-12" },
  since: "2026-11-27T12:00:00+09:00",
  changed: ["decision:D-05", "task:TK-04", "topic_note:NT-p2", "topic_note:NT-s2", "decision:D-03"],
  acks: { "D-05": { total: 5, acked: 3, mine: false } },
  resources: extractResources(resourceMsgs),
  participation: { m1: { onTime: 1, late: 0 }, m2: { onTime: 1, late: 0 }, m3: { onTime: 0, late: 1 } },
  myAcks: 2,
};

export type DemoSubmissionItem = {
  id: string;
  url: string;
  submittedAt: string;
  lateMinutes: number;
  submittedBy: { userId: string; name: string } | null;
};

export const DEMO_TK01_SUBMISSION: DemoSubmissionItem = {
  id: "SUB-01",
  url: "https://docs.example.com/saida-survey-v2",
  submittedAt: "2026-11-28T10:15:00+09:00",
  lateMinutes: 0,
  submittedBy: P.m1,
};

export const DEMO_SUBMISSIONS: Record<string, DemoSubmissionItem[]> = {
  "TK-03": [
    {
      id: "SUB-03",
      url: "https://docs.example.com/saida-competitors",
      submittedAt: "2026-11-30T00:18:00+09:00",
      lateMinutes: 18,
      submittedBy: P.m3,
    },
  ],
  "TK-06": [
    {
      id: "SUB-06",
      url: "https://docs.example.com/saida-kickoff-notes",
      submittedAt: "2026-11-21T18:40:00+09:00",
      lateMinutes: 0,
      submittedBy: P.m2,
    },
  ],
};

// 본인(김하늘)에게만 보이는 개인 요청·리마인드
export const DEMO_NUDGES: MyNudge[] = [
  { id: "NG-01", kind: "opinion_request", topic: "발표자 정하기", body: "(논의 후) 의견을 주세요! 어제 발표자를 1명으로 할지 2명으로 할지 이야기가 오갔어요.", createdAt: "2026-11-28T09:10:00+09:00" },
  { id: "NG-03", kind: "decision_changed", topic: "정기 회의를 수요일 저녁 9시로 옮김", body: "결정이 바뀌었어요. 팀 현황에서 확인하고 [확인했어요]를 눌러 주세요. 확인은 동의가 아니에요.", createdAt: "2026-11-28T09:05:00+09:00", linkPath: "/team?station=d:D-05" },
  { id: "NG-02", kind: "deadline_reminder", topic: "설문조사 문항 초안 작성", body: "11/30(일) 마감인 내 업무예요.", createdAt: "2026-11-28T09:00:00+09:00" },
];

// /demo 시연 재생(설계 §8.1 + P11 통합): 저장해 둔 결과로 AI·서버 호출 없이 끝까지 재생한다(실제 사람·대화 아님).
// 편지 순화 결과는 tests/fixtures/ai/soften-samples.json의 '마감 지연' 예시(직접 쓴 예시 응답)와 같은 내용이다.
import type { LetterDraft } from "../letters/view.ts";
import type { Board, BoardTask } from "../model/board.ts";
import { DEMO_BOARD, DEMO_ME, DEMO_UPLOAD } from "./board.ts";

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

// ── 시연 장면(P11): 0 준비 → 1 분석 모션 → 2 반영 대기 → 3 비교·승인 → 4 결과물 제출 → 5 결정 확인 → 6 편지 전달 → 7 축하 ──

export const SCENES = [
  "준비",
  "분석 모션",
  "반영 대기",
  "비교·승인",
  "결과물 제출",
  "결정 확인",
  "편지 전달",
  "축하",
] as const;
export const LAST_SCENE = SCENES.length - 1;

// 발표 모드(?present=1) 상단 자막(P12): 장면마다 한 줄. 장면 수·순서는 SCENES와 같다
export const CAPTIONS: readonly string[] = [
  "단톡방 대화 파일을 사이다에게 건네면 시작해요",
  "읽기 → 중복 거르기 → 민감 정보 가리기 → 주제 묶기, 실제 단계를 그대로 보여 줘요",
  "논의 흐름만 바로 정리하고, 업무·결정은 승인 전까지 팀 현황에 넣지 않아요",
  "비슷한 기존 업무를 찾아, 바뀐 칸만 골라 반영해요",
  "링크를 내면 정시·지각을 서버가 판정해요. 제출해도 '끝남'은 자동이 아니에요",
  "바뀐 결정은 '확인했어요'를 받아요. 누가 안 눌렀는지는 보이지 않아요",
  "직접 하기 어려운 말은 사이다가 다듬어 익명으로 전해요",
  "흩어진 대화는 잇고, 못다 한 말은 전하다",
];

// 장면이 바뀌면 차례로 스크롤해 각각 2초 동안 강조할 핵심 요소(CSS 선택자, 화면에 보이는 것만). 없는 장면은 빈 목록
// 장면 2: '반영 대기 N개' → 노선도의 새 역(좁은 화면에서는 팀 현황 대신 요약 카드)
export const SPOTLIGHT: Record<number, string[]> = {
  2: [".pending-note", ".metro-st.is-new", ".board-summary"],
  3: [".review-match"],
  4: ["[data-demo-focus='submit']", "[data-demo-focus='ask']"],
  5: [".chat-card:has(.ack-block)"],
  6: [".letter-card .changes"],
};

// 장면 3에서 승인해 팀 현황에 들어온 업무 ID(장면 3·4 동안 '방금 승인' 표시)
export function justApprovedIds(st: DemoState, board: Board): Set<string> {
  if (st.scene !== 3 && st.scene !== 4) return new Set();
  if (st.scene === 3) {
    const out = new Set<string>();
    const dx1 = st.reviews["DX-1"];
    if (dx1?.action === "approve") out.add(dx1.mode === "new" ? "TK-DX1" : "TK-01");
    if (st.reviews["DX-2"]?.action === "approve") out.add("TK-02");
    return out;
  }
  return new Set(board.tasks.filter((t) => ["TK-01", "TK-02", "TK-DX1"].includes(t.id) && t.approvedBy?.userId === DEMO_ME.userId).map((t) => t.id));
}

// 예시 파일을 건네기 전 팀 현황: 예시 업로드(U-1127-01)가 만든 항목 중 11월 26일 이전 근거만 있는 것(그 전부터 있던 것으로 봄)
const BEFORE_CUT = "2026-11-26T00:00:00+09:00";
const early = (ev: { sentAt: string }[]) => ev.length > 0 && ev.every((e) => Date.parse(e.sentAt) < Date.parse(BEFORE_CUT));
const earlyTask = (t: Board["tasks"][number]) => t.status === "done" ? early(t.doneEvidence) && early(t.evidence) : early(t.evidence);
export const DEMO_BOARD_BEFORE: Board = {
  ...DEMO_BOARD,
  lastUploadAt: "2026-11-25T22:00:00+09:00",
  topics: DEMO_BOARD.topics.filter((p) => early(p.evidence.slice(0, 1))).map((p) => ({ ...p, notes: (p.notes ?? []).filter((n) => early(n.evidence)) })),
  tasks: DEMO_BOARD.tasks.filter(earlyTask),
  decisions: DEMO_BOARD.decisions.filter((d) => early(d.evidence)),
  clarifications: [],
  notices: [],
  changed: [],
  acks: {},
  pending: 0,
  resources: (DEMO_BOARD.resources ?? []).filter((r) => Date.parse(r.sentAt) < Date.parse(BEFORE_CUT)),
};

function newTopicKeys(): string[] {
  const b = DEMO_BOARD_BEFORE;
  const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id);
  return [
    ...DEMO_BOARD.topics.flatMap((p) => (p.notes ?? []).filter((n) => !b.topics.some((q) => (q.notes ?? []).some((m) => m.id === n.id))).map((n) => `topic_note:${n.id}`)),
    ...DEMO_BOARD.topics.filter((p) => !has(b.topics, p.id)).map((p) => `topic:${p.id}`),
  ];
}

// 파일을 정리한 뒤: 새로 생긴 항목을 '바뀐 곳'으로
function newKeys(): string[] {
  const b = DEMO_BOARD_BEFORE;
  const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id);
  return [
    ...DEMO_BOARD.tasks.filter((t) => !has(b.tasks, t.id)).map((t) => `task:${t.id}`),
    ...DEMO_BOARD.decisions.filter((d) => !has(b.decisions, d.id)).map((d) => `decision:${d.id}`),
    ...newTopicKeys(),
  ];
}

// 장면 3에서 ReviewCards가 보여 줄 저장된 후보 2건(기존 업무 비교 1건 + 새 업무 후보 1건)
export type DemoEv = { id: string; sentAt: string; sender: string; text: string };
export type DemoMatch = {
  taskId: string;
  title: string;
  requirements: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  due: string | null;
  status: string | null;
  score: number;
  possibleDuplicate: boolean;
  reasons: string[];
};
export type DemoCmp = {
  type: "new_candidate" | "possible_duplicate";
  bestMatch: DemoMatch | null;
  changes: Record<"assignee" | "due" | "title" | "requirements", { changed: boolean; from: string | null; to: string | null }> | null;
};
export type DemoReviewExtraction = {
  id: string;
  kind: "task" | "decision" | "undecided" | "issue";
  content: Record<string, unknown>;
  evidence: DemoEv[];
  canDecide: boolean;
  quick: boolean;
};

export const DEMO_REVIEW_ITEMS: DemoReviewExtraction[] = [
  {
    id: "DX-1",
    kind: "task",
    content: {
      title: "설문조사 문항 초안 작성 (수정본)",
      assigneeUserId: "m1",
      assigneeName: "김하늘",
      due: "2026-12-01",
      requirements: "구글 폼 10문항 이내, 팀원 검토 의견 반영",
      status: "planned",
      compare: {
        type: "possible_duplicate",
        bestMatch: {
          taskId: "TK-01",
          title: "설문조사 문항 초안 작성",
          requirements: "구글 폼 10문항 이내, 배경·경험·개선점 포함",
          assigneeId: "m1",
          assigneeName: "김하늘",
          due: "2026-11-30",
          status: "in_progress",
          score: 0.68,
          possibleDuplicate: true,
          reasons: ["제목·내용이 비슷해요"],
        },
        changes: {
          assignee: { changed: false, from: "김하늘", to: "김하늘" },
          due: { changed: true, from: "2026-11-30", to: "2026-12-01" },
          title: { changed: true, from: "설문조사 문항 초안 작성", to: "설문조사 문항 초안 작성 (수정본)" },
          requirements: { changed: true, from: "구글 폼 10문항 이내, 배경·경험·개선점 포함", to: "구글 폼 10문항 이내, 팀원 검토 의견 반영" },
        },
      } satisfies DemoCmp,
    },
    evidence: [
      { id: "M-0480", sentAt: "2026-11-27T19:20:00+09:00", sender: "김하늘", text: "설문조사 문항 초안은 팀원 검토 의견 반영해서 12월 1일까지 다시 정리해 올릴게요!" },
    ],
    canDecide: true,
    quick: false,
  },
  {
    id: "DX-2",
    kind: "task",
    content: {
      title: "발표 자료 3~5장 (서비스 흐름)",
      assigneeUserId: "m1",
      assigneeName: "김하늘",
      due: "2026-12-03",
      requirements: "시연 흐름 4장 이상, 화면 캡처 포함",
      status: "planned",
      compare: {
        type: "new_candidate",
        bestMatch: {
          taskId: "TK-06",
          title: "주제 선정 회의록 공유",
          requirements: "결정 사항·역할 분담 요약",
          assigneeId: "m2",
          assigneeName: "박서준",
          due: "2026-11-21",
          status: "done",
          score: 0.04,
          possibleDuplicate: false,
          reasons: [],
        },
        changes: null,
      } satisfies DemoCmp,
    },
    evidence: [
      { id: "M-0450", sentAt: "2026-11-26T22:10:00+09:00", sender: "유나", text: "흐름 파트는 하늘님이 다음 주 수요일까지 부탁드려요" },
    ],
    canDecide: true,
    quick: true,
  },
];

export type DemoReviewDecision = {
  action: "approve" | "reject";
  mode?: "new" | "merge";
  fields?: string[];
  edited?: { title?: string; assigneeUserId?: string | null; due?: string | null; requirements?: string | null };
};

export type DemoState = {
  scene: number;
  reviews: Record<string, DemoReviewDecision>;
  submitted: boolean;
  markedDone: boolean;
  acked: boolean;
};

export const DEMO_START: DemoState = {
  scene: 0,
  reviews: {},
  submitted: false,
  markedDone: false,
  acked: false,
};

function applyDx1Merge(base: BoardTask, dec: DemoReviewDecision | undefined, forceDefault: boolean): BoardTask {
  if (!dec && !forceDefault) return base;
  if (dec?.action === "reject") return base;
  if (dec && dec.mode === "new") return base;
  const fields = new Set(dec?.fields ?? ["due", "requirements"]);
  const ed = dec?.edited;
  const nextTitle = ed?.title ?? (fields.has("title") ? "설문조사 문항 초안 작성 (수정본)" : base.title);
  const nextDue = ed && "due" in ed ? (ed.due ?? null) : fields.has("due") ? "2026-12-01" : base.due;
  const nextReq = ed && "requirements" in ed ? (ed.requirements ?? null) : fields.has("requirements") ? "구글 폼 10문항 이내, 팀원 검토 의견 반영" : base.requirements;
  let nextAssignee = base.assignee;
  if (ed && "assigneeUserId" in ed) {
    const m = DEMO_BOARD.members.find((x) => x.userId === ed.assigneeUserId);
    nextAssignee = m ? { userId: m.userId, name: m.name ?? "" } : null;
  }
  return {
    ...base,
    title: nextTitle,
    due: nextDue,
    requirements: nextReq,
    assignee: nextAssignee,
    approvedBy: DEMO_ME,
    editedBy: ed ? DEMO_ME : base.editedBy,
    editedAt: ed ? "2026-11-28T10:00:00+09:00" : base.editedAt,
  };
}

// 장면 상태 → 화면에 보일 팀 현황(저장하지 않고 매번 계산)
export function demoBoard(st: DemoState): Board {
  if (st.scene < 2) return DEMO_BOARD_BEFORE;

  const pending = DEMO_REVIEW_ITEMS.filter((x) => !st.reviews[x.id]).length;

  // 장면 2(반영 대기): 주제·논의 흐름만 바로 반영, 새 업무·결정은 승인 전까지 팀 현황에 들어가지 않음
  if (st.scene === 2) {
    return {
      ...DEMO_BOARD_BEFORE,
      lastUploadAt: DEMO_BOARD.lastUploadAt,
      topics: DEMO_BOARD.topics,
      notices: DEMO_BOARD.notices,
      resources: DEMO_BOARD.resources,
      since: DEMO_BOARD_BEFORE.lastUploadAt,
      changed: newTopicKeys(),
      pending,
    };
  }

  // 장면 3(비교·승인): 기존 업무와 비교해 승인한 후보만 팀 현황에 반영
  if (st.scene === 3) {
    const dx1 = st.reviews["DX-1"];
    const dx2 = st.reviews["DX-2"];
    const changed = newTopicKeys();
    const tasks: BoardTask[] = DEMO_BOARD_BEFORE.tasks.map((t) => {
      if (t.id !== "TK-01" || dx1?.action !== "approve" || dx1.mode === "new") return t;
      changed.push("task:TK-01");
      return applyDx1Merge(t, dx1, false);
    });
    if (dx1?.action === "approve" && dx1.mode === "new") {
      const ed = dx1.edited;
      const m = ed?.assigneeUserId ? DEMO_BOARD.members.find((x) => x.userId === ed.assigneeUserId) : DEMO_ME;
      tasks.push({
        origin: "ai",
        uploadId: DEMO_UPLOAD,
        editedBy: ed ? DEMO_ME : null,
        editedAt: ed ? "2026-11-28T10:00:00+09:00" : null,
        approvedBy: DEMO_ME,
        id: "TK-DX1",
        topicId: "P-survey",
        title: ed?.title ?? "설문조사 문항 초안 작성 (수정본)",
        assignee: m ? { userId: m.userId, name: m.name ?? "" } : null,
        assignedBy: null,
        due: ed && "due" in ed ? (ed.due ?? null) : "2026-12-01",
        dueComputed: false,
        status: "planned",
        requirements: ed && "requirements" in ed ? (ed.requirements ?? null) : "구글 폼 10문항 이내, 팀원 검토 의견 반영",
        submission: { state: "not_submitted", count: 0, latestAt: null },
        evidence: [DEMO_BOARD.topics[0].evidence[0]],
        doneEvidence: [],
        createdAt: DEMO_BOARD.lastUploadAt ?? "2026-11-27T23:40:00+09:00",
      });
      changed.push("task:TK-DX1");
    }
    if (dx2?.action === "approve") {
      const base = DEMO_BOARD.tasks.find((t) => t.id === "TK-02")!;
      const ed = dx2.edited;
      const m = ed && "assigneeUserId" in ed ? DEMO_BOARD.members.find((x) => x.userId === ed.assigneeUserId) : base.assignee;
      tasks.push({
        ...base,
        title: ed?.title ?? base.title,
        due: ed && "due" in ed ? (ed.due ?? null) : base.due,
        requirements: ed && "requirements" in ed ? (ed.requirements ?? null) : base.requirements,
        assignee: m ? { userId: m.userId, name: m.name ?? "" } : null,
        approvedBy: DEMO_ME,
        editedBy: ed ? DEMO_ME : null,
        editedAt: ed ? "2026-11-28T10:00:00+09:00" : null,
      });
      changed.push("task:TK-02");
    }
    return {
      ...DEMO_BOARD_BEFORE,
      lastUploadAt: DEMO_BOARD.lastUploadAt,
      topics: DEMO_BOARD.topics,
      tasks,
      notices: DEMO_BOARD.notices,
      resources: DEMO_BOARD.resources,
      since: DEMO_BOARD_BEFORE.lastUploadAt,
      changed,
      pending,
    };
  }

  // 장면 4 이후(결과물 제출·결정 확인·편지 전달·축하): 승인된 팀 현황 + 제출 상태 반영
  const dx1 = st.reviews["DX-1"];
  const tasks = DEMO_BOARD.tasks.map((t) => {
    if (t.id !== "TK-01") return t;
    const merged = applyDx1Merge(t, dx1, true);
    return {
      ...merged,
      status: st.markedDone ? ("done" as const) : ("in_progress" as const),
      submission: st.submitted
        ? { state: "submitted" as const, count: 1, latestAt: "2026-11-28T10:15:00+09:00" }
        : { state: "not_submitted" as const, count: 0, latestAt: null },
    };
  });
  const ack = DEMO_BOARD.acks?.["D-05"] ?? { total: 5, acked: 3, mine: false };
  return {
    ...DEMO_BOARD,
    tasks,
    clarifications: [],
    changed: [...newKeys(), ...(st.reviews["DX-1"]?.action !== "reject" ? ["task:TK-01"] : [])],
    since: DEMO_BOARD_BEFORE.lastUploadAt,
    acks: { "D-05": st.acked ? { ...ack, acked: ack.acked + 1, mine: true } : ack },
    pending: 0,
  };
}

// 분석 모션에 보여 줄 처리 결과(예시 파일 tests/fixtures/kakao-mac-a.csv를 실제로 읽었을 때와 같은 숫자는 아님 — 시연용 고정값)
export const DEMO_REPLAY = { file: "sample-team-chat.csv", format: "카톡 Mac CSV", lines: 16, newMessages: 14, duplicates: 2, masked: 1, batches: 3 };
export const DEMO_SUMMARY = { topics: 4, pending: 2, uploadId: DEMO_UPLOAD };

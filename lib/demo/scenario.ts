// /demo 시연 재생(설계 §8.1)에 쓰는 저장해 둔 결과. AI를 부르지 않고 매번 같은 결과를 보여 준다(실제 사람·대화 아님).
// 편지 순화 결과는 tests/fixtures/ai/soften-samples.json의 '마감 지연' 예시(직접 쓴 예시 응답)와 같은 내용이다.
import type { LetterDraft } from "../letters/view.ts";
import type { Board } from "../model/board.ts";
import { DEMO_BOARD, DEMO_UPLOAD } from "./board.ts";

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

// ── 시연 장면(설계 §8.1): 0 준비 → 1 분석 모션 → 2 현황 갱신·바뀐 곳 강조 → 3 확인 필요 질문 → 4 결정 확인 → 5 편지 전달 → 6 축하 ──

export const SCENES = ["준비", "분석 모션", "현황 갱신", "확인 필요 질문", "결정 확인", "편지 전달", "축하"] as const;
export const LAST_SCENE = SCENES.length - 1;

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
  resources: (DEMO_BOARD.resources ?? []).filter((r) => Date.parse(r.sentAt) < Date.parse(BEFORE_CUT)),
};

// 파일을 정리한 뒤: 새로 생긴 항목을 '바뀐 곳'으로
function newKeys(): string[] {
  const b = DEMO_BOARD_BEFORE;
  const has = (list: { id: string }[], id: string) => list.some((x) => x.id === id);
  return [
    ...DEMO_BOARD.tasks.filter((t) => !has(b.tasks, t.id)).map((t) => `task:${t.id}`),
    ...DEMO_BOARD.decisions.filter((d) => !has(b.decisions, d.id)).map((d) => `decision:${d.id}`),
    ...DEMO_BOARD.topics.flatMap((p) => (p.notes ?? []).filter((n) => !b.topics.some((q) => (q.notes ?? []).some((m) => m.id === n.id))).map((n) => `topic_note:${n.id}`)),
    ...DEMO_BOARD.topics.filter((p) => !has(b.topics, p.id)).map((p) => `topic:${p.id}`),
  ];
}

export type DemoState = { scene: number; answers: Record<string, { assigneeUserId?: string; due?: string; unknown?: true }>; acked: boolean };
export const DEMO_START: DemoState = { scene: 0, answers: {}, acked: false };

// 장면 상태 → 화면에 보일 팀 현황(저장하지 않고 매번 계산)
export function demoBoard(st: DemoState): Board {
  if (st.scene < 2) return DEMO_BOARD_BEFORE;
  const members = DEMO_BOARD.members;
  const tasks = DEMO_BOARD.tasks.map((t) => {
    const c = DEMO_BOARD.clarifications.find((x) => x.taskId === t.id && st.answers[x.id] && !st.answers[x.id].unknown);
    if (!c) return t;
    const a = st.answers[c.id];
    if (c.field === "assignee" && a.assigneeUserId) {
      const m = members.find((x) => x.userId === a.assigneeUserId);
      return { ...t, assignee: m ? { userId: m.userId, name: m.name ?? "" } : t.assignee, status: t.status === "needs_check" ? ("planned" as const) : t.status, editedBy: { userId: "m1", name: "김하늘" }, editedAt: "2026-11-28T10:00:00+09:00" };
    }
    if (c.field === "due" && a.due) return { ...t, due: a.due, dueComputed: false, status: t.assignee ? ("planned" as const) : t.status, editedBy: { userId: "m1", name: "김하늘" }, editedAt: "2026-11-28T10:00:00+09:00" };
    return t;
  });
  const ack = DEMO_BOARD.acks?.["D-05"] ?? { total: 5, acked: 3, mine: false };
  return {
    ...DEMO_BOARD,
    tasks,
    clarifications: DEMO_BOARD.clarifications.filter((c) => !st.answers[c.id]),
    changed: newKeys(),
    since: DEMO_BOARD_BEFORE.lastUploadAt,
    acks: { "D-05": st.acked ? { ...ack, acked: ack.acked + 1, mine: true } : ack },
  };
}

// 분석 모션에 보여 줄 처리 결과(예시 파일 tests/fixtures/kakao-mac-a.csv를 실제로 읽었을 때와 같은 숫자는 아님 — 시연용 고정값)
export const DEMO_REPLAY = { file: "sample-team-chat.csv", format: "카톡 Mac CSV", lines: 16, newMessages: 14, duplicates: 2, masked: 1, batches: 3 };
export const DEMO_SUMMARY = { topics: 4, resolved: 1, checks: 2, uploadId: DEMO_UPLOAD };

// 자동 반영 계획(설계 §5.6). 검증한 후보(postProcess 결과) → DB에 쓸 행 목록. 외부 호출·server-only 없음(테스트용).
// 규칙:
// - 근거가 있는 논의·쟁점·결정·업무는 'AI 정리'(origin ai, 사람이 고치기 전까지)로 바로 반영하고 모두 change_log에 남긴다.
// - '해결됨'은 서버가 다시 확인한다: 완료 근거 메시지를 보낸 사람이 그 업무의 담당자로 연결돼 있고, 분명한 완료 발언이거나
//   그 업무의 결과물(제목 낱말이 들어간 링크·파일)일 때만. 아니면 '확인 필요'(완료가 애매함).
// - 담당자·마감이 없거나 이름이 팀원과 연결되지 않았으면 '확인 필요'. 업로드 1건당 5개까지만 대화에서 묻는다.
// - 다른 사람이 담당을 정했으면(대화에서 그 메시지를 보낸 팀원) 정한 사람을 남기고 담당자에게 개인 요청(assignment).
import type { Candidate } from "./extract.ts";

export const MAX_CHAT_QUESTIONS = 5;

export type MsgInfo = { senderMemberId: string | null; content: string; sentAt: string };
export type TaskState = { id: string; title: string; assigneeUserId: string | null; due: string | null; status: string };

export type ApplyCtx = {
  teamId: string;
  uploadId: string;
  messages: Map<string, MsgInfo>;
  existingTasks: Map<string, TaskState>;
  askedSoFar: number; // 이 업로드에서 이미 대화로 물은 확인 필요 수
  newId: () => string;
};

type Row = Record<string, unknown>;
export type LogRow = { entity: "topic" | "topic_note" | "task" | "decision" | "clarification"; entityId: string; action: "create" | "update"; before: Row | null; after: Row | null };
export type Plan = {
  topics: { id: string; title: string }[];
  notes: { id: string; topicId: string | null; content: string; evidence: string[] }[];
  decisions: { id: string; topicId: string | null; content: string; kind: "decided" | "undecided"; evidence: string[]; supersedesId: string | null }[];
  tasks: { id: string; topicId: string | null; title: string; assigneeUserId: string | null; assignedBy: string | null; assignedVia: "chat" | "self" | null; due: string | null; dueComputed: boolean; status: string; evidence: string[]; doneEvidence: string[] }[];
  taskUpdates: { id: string; set: Row; before: Row }[];
  clarifications: { id: string; taskId: string; field: "assignee" | "due" | "done"; reason: "missing" | "conflict" | "unknown_name" | "vague_done"; askInChat: boolean; options: unknown[] }[];
  nudges: { recipient: string; kind: "assignment"; topic: string; body: string; taskId: string; key: string }[];
  log: LogRow[];
  summary: { topics: number; resolved: number; checks: number; decisions: number; tasks: number };
};

// ── '해결됨' 검증 ──
const DONE_WORDS = /(했어요|했습니다|했어\b|했음|완료|끝났|끝냈|마쳤|제출했|제출 완료|올렸어|올렸습니다|공유했|업로드했|보냈어요|보냈습니다|드렸어요|드렸습니다|다 했)/;
const NOT_DONE = /(못\s?했|안\s?했|아직|할게|하겠|할 예정|예정이|까지\s?할|하려고|해야|\?|나요|했나|됐나|었나|대요|래요|다던데|했다고|했대)/;
const RESULT = /(https?:\/\/\S+|\S+\.(pdf|pptx?|docx?|xlsx?|hwp|hwpx|zip|png|jpe?g|key)\b)/i;
const words = (s: string) => (s.match(/[\p{L}\p{N}]{2,}/gu) ?? []).map((w) => w.toLowerCase());

export function isCompletion(content: string, taskTitle: string): boolean {
  if (NOT_DONE.test(content)) return false;
  if (DONE_WORDS.test(content)) return true;
  // 결과물 공유: 링크·파일 이름에 그 업무 제목의 낱말이 들어 있어야 함(다른 업무의 링크만 있는 경우를 거름)
  if (RESULT.test(content)) {
    const title = words(taskTitle);
    const body = words(content);
    return title.some((w) => body.some((b) => b.includes(w)));
  }
  return false;
}

export function verifyDone(evidenceIds: string[], assignee: string | null, taskTitle: string, messages: Map<string, MsgInfo>): string[] {
  if (!assignee) return [];
  return evidenceIds.filter((id) => {
    const m = messages.get(id);
    return !!m && m.senderMemberId === assignee && isCompletion(m.content, taskTitle);
  });
}

function assigneeReason(note: unknown): "missing" | "conflict" | "unknown_name" {
  const n = String(note ?? "");
  if (/충돌|서로 다름|conflict/.test(n)) return "conflict";
  if (/연결 안 된|호칭|대화에 없는/.test(n)) return "unknown_name";
  return "missing";
}

export function planApply(candidates: Candidate[], ctx: ApplyCtx): Plan {
  const plan: Plan = { topics: [], notes: [], decisions: [], tasks: [], taskUpdates: [], clarifications: [], nudges: [], log: [], summary: { topics: 0, resolved: 0, checks: 0, decisions: 0, tasks: 0 } };
  const topicIds = new Map<string, string>(); // 주제 참조 → 주제 ID
  const touchedTopics = new Set<string>();
  let asked = ctx.askedSoFar;

  const topicOf = (ref: string | null | undefined): string | null => {
    if (!ref) return null;
    if (ref.startsWith("existing:")) return ref.slice("existing:".length);
    return topicIds.get(ref) ?? null;
  };
  const ask = (taskId: string, field: Plan["clarifications"][number]["field"], reason: Plan["clarifications"][number]["reason"], options: unknown[] = []) => {
    const askInChat = asked < MAX_CHAT_QUESTIONS;
    if (askInChat) asked++;
    const id = ctx.newId();
    plan.clarifications.push({ id, taskId, field, reason, askInChat, options });
    plan.log.push({ entity: "clarification", entityId: id, action: "create", before: null, after: { taskId, field, reason } });
  };
  const firstSender = (ids: string[]) => {
    const ms = ids.map((id) => ({ id, m: ctx.messages.get(id) })).filter((x) => x.m).sort((a, b) => a.m!.sentAt.localeCompare(b.m!.sentAt));
    return ms.find((x) => x.m!.senderMemberId)?.m!.senderMemberId ?? null;
  };

  // 1) 주제: 새 주제는 한 번만 만들고, 논의 흐름은 메모로
  for (const c of candidates.filter((x) => x.kind === "topic")) {
    const ref = String(c.content.ref ?? c.topicRef ?? "");
    let topicId = topicOf(ref);
    if (!topicId && ref.startsWith("new:")) {
      topicId = ctx.newId();
      topicIds.set(ref, topicId);
      const title = String(c.content.title ?? c.content.summary ?? "").slice(0, 80) || "이름 없는 주제";
      plan.topics.push({ id: topicId, title });
      plan.log.push({ entity: "topic", entityId: topicId, action: "create", before: null, after: { title } });
    }
    if (topicId) touchedTopics.add(topicId);
    const noteId = ctx.newId();
    const content = String(c.content.summary ?? "").slice(0, 300);
    plan.notes.push({ id: noteId, topicId, content, evidence: c.evidenceMessageIds });
    plan.log.push({ entity: "topic_note", entityId: noteId, action: "create", before: null, after: { topicId, content } });
  }

  // 2) 쟁점·결정·미결정
  for (const c of candidates.filter((x) => x.kind === "issue" || x.kind === "decision" || x.kind === "undecided")) {
    const id = ctx.newId();
    const topicId = topicOf(c.topicRef);
    if (topicId) touchedTopics.add(topicId);
    const kind = c.kind === "decision" ? "decided" : "undecided";
    const content = String(c.content.content ?? c.content.summary ?? "");
    const supersedesId = (c.content.supersedesId as string | null | undefined) ?? null;
    plan.decisions.push({ id, topicId, content, kind, evidence: c.evidenceMessageIds, supersedesId });
    plan.log.push({ entity: "decision", entityId: id, action: "create", before: null, after: { content, kind, topicId, supersedesId } });
    plan.summary.decisions++;
  }

  // 3) 새 업무
  for (const c of candidates.filter((x) => x.kind === "task")) {
    const id = ctx.newId();
    const topicId = topicOf(c.topicRef);
    if (topicId) touchedTopics.add(topicId);
    const title = String(c.content.title);
    const assignee = (c.content.assigneeUserId as string | null) ?? null;
    const sender = firstSender(c.evidenceMessageIds);
    const assignedBy = assignee ? (sender ?? null) : null;
    const assignedVia = assignee ? (sender && sender !== assignee ? "chat" : sender === assignee ? "self" : null) : null;
    let status = String(c.content.status ?? "planned");
    let doneEvidence: string[] = [];
    let vague = false;
    if (status === "done") {
      doneEvidence = verifyDone((c.content.doneEvidenceIds as string[]) ?? [], assignee, title, ctx.messages);
      if (!doneEvidence.length) { status = "needs_check"; vague = true; }
    }
    if (!assignee && status !== "done") status = "needs_check";
    const due = (c.content.due as string | null) ?? null;
    plan.tasks.push({ id, topicId, title, assigneeUserId: assignee, assignedBy, assignedVia, due, dueComputed: !!c.content.dueComputed, status, evidence: c.evidenceMessageIds, doneEvidence });
    plan.log.push({ entity: "task", entityId: id, action: "create", before: null, after: { title, assigneeUserId: assignee, due, status, topicId } });
    plan.summary.tasks++;
    if (status === "done") plan.summary.resolved++;
    if (!assignee) ask(id, "assignee", assigneeReason(c.content.assigneeNote));
    if (!due && status !== "done" && !vague) ask(id, "due", c.content.dueNote && /다름|충돌/.test(String(c.content.dueNote)) ? "conflict" : "missing");
    if (vague) ask(id, "done", "vague_done");
    if (assignee && assignedVia === "chat" && assignedBy) {
      plan.nudges.push({ recipient: assignee, kind: "assignment", topic: title, body: "팀원이 대화에서 이 일을 맡겼어요. 다르면 바꿀 수 있어요.", taskId: id, key: `assign:${id}` });
    }
  }

  // 4) 기존 업무 바뀜(대화에 근거가 있으면 바로 반영, 바꾸기 전 값은 change_log에)
  for (const c of candidates.filter((x) => x.kind === "change")) {
    const task = ctx.existingTasks.get(String(c.content.taskId));
    if (!task) continue;
    const ch = c.content.changes as Record<string, { from?: unknown; to: unknown; toUserId?: string | null; computed?: boolean; doneEvidenceIds?: string[] }>;
    const set: Row = {};
    const before: Row = {};
    if (ch.assignee) {
      const to = ch.assignee.toUserId ?? null;
      if (!to) ask(task.id, "assignee", "unknown_name");
      else if (to !== task.assigneeUserId) {
        const sender = firstSender(c.evidenceMessageIds);
        Object.assign(before, { assignee_user_id: task.assigneeUserId });
        Object.assign(set, { assignee_user_id: to, assigned_by: sender, assigned_via: sender && sender !== to ? "chat" : "self" });
        if (sender && sender !== to) plan.nudges.push({ recipient: to, kind: "assignment", topic: task.title, body: "팀원이 대화에서 이 일을 맡겼어요. 다르면 바꿀 수 있어요.", taskId: task.id, key: `assign:${task.id}:${c.evidenceMessageIds[0] ?? ""}` });
      }
    }
    if (ch.due && ch.due.to && ch.due.to !== task.due) {
      Object.assign(before, { due: task.due });
      Object.assign(set, { due: ch.due.to, due_computed: !!ch.due.computed });
    }
    if (ch.title && ch.title.to && ch.title.to !== task.title) {
      Object.assign(before, { title: task.title });
      Object.assign(set, { title: String(ch.title.to).slice(0, 100) });
    }
    if (ch.status && ch.status.to !== task.status) {
      if (ch.status.to === "done") {
        const owner = (set.assignee_user_id as string | undefined) ?? task.assigneeUserId;
        const ok = verifyDone(ch.status.doneEvidenceIds ?? c.evidenceMessageIds, owner, task.title, ctx.messages);
        if (ok.length) {
          Object.assign(before, { status: task.status });
          Object.assign(set, { status: "done", done_evidence_message_ids: ok });
          plan.summary.resolved++;
        } else ask(task.id, "done", "vague_done");
      } else {
        Object.assign(before, { status: task.status });
        Object.assign(set, { status: ch.status.to });
      }
    }
    if (Object.keys(set).length) {
      plan.taskUpdates.push({ id: task.id, set, before });
      plan.log.push({ entity: "task", entityId: task.id, action: "update", before, after: set });
    }
  }

  plan.summary.topics = touchedTopics.size;
  plan.summary.checks = plan.clarifications.length;
  return plan;
}

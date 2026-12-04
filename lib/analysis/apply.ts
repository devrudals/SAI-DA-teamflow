// 반영 계획(B안 통합 P8, CLAUDE.md 3차 결정). 검증한 후보(postProcess 결과) → DB에 쓸 행 목록. 외부 호출·server-only 없음(테스트용).
// 규칙:
// - 바로 반영: 주제(topics)와 논의 흐름(topic_notes)만. 'AI 정리'(origin ai)로 넣고 change_log에 남겨 되돌릴 수 있다.
// - 후보로 보관(사람이 승인해야 팀 현황에 나옴): 새 업무·결정·미결정·쟁점은 extractions(대기), 기존 업무의 담당자·마감·제목·수행 조건 변경과
//   업무 완료('해결됨')는 proposals(before/after). 새 업무 후보는 기존 업무와 한 번 더 비교(compare.ts)해 가장 비슷한 업무를 붙인다.
// - '해결됨' 후보도 서버가 다시 확인한다: 완료 근거 메시지를 보낸 사람이 그 업무의 담당자로 연결돼 있고, 분명한 완료 발언이거나
//   그 업무의 결과물(제목 낱말이 들어간 링크·파일)일 때만 완료 후보. 애매하면 완료로 올리지 않고 '끝났는지 확인 필요'로 표시한다.
// - 기존 업무의 '끝났는지 애매함'은 업무를 바꾸지 않는 질문이라 확인 필요(clarifications)로 바로 묻는다(업로드 1건당 5개까지 대화에서).
// - 담당 지정 개인 요청(assignment)·바뀐 결정 알림은 승인할 때 만든다(lib/analysis/decide.ts).
import type { Candidate } from "./extract.ts";
import { compareTaskCandidate, type CompareResult, type CompareTask } from "./compare.ts";

export const MAX_CHAT_QUESTIONS = 5;

export type MsgInfo = { senderMemberId: string | null; content: string; sentAt: string };
export type TaskState = { id: string; title: string; assigneeUserId: string | null; due: string | null; status: string; requirements?: string | null };

export type ApplyCtx = {
  teamId: string;
  uploadId: string;
  messages: Map<string, MsgInfo>;
  existingTasks: Map<string, TaskState>;
  compareTasks?: CompareTask[]; // 새 업무 후보와 비교할 팀의 업무(되돌리지 않은 것)
  askedSoFar: number; // 이 업로드에서 이미 대화로 물은 확인 필요 수
  newId: () => string;
};

type Row = Record<string, unknown>;
export type LogRow = { entity: "topic" | "topic_note" | "clarification"; entityId: string; action: "create"; before: null; after: Row };
export type PendingKind = "task" | "decision" | "undecided" | "issue";
export type Plan = {
  topics: { id: string; title: string }[];
  notes: { id: string; topicId: string | null; content: string; evidence: string[] }[];
  extractions: { id: string; kind: PendingKind; content: Row; evidence: string[] }[];
  proposals: { id: string; taskId: string; before: Row; after: Row; reason: string; evidence: string[] }[];
  clarifications: { id: string; taskId: string; field: "done"; reason: "vague_done"; askInChat: boolean; options: unknown[] }[];
  log: LogRow[];
  summary: { topics: number; pending: number; tasks: number; decisions: number; changes: number; checks: number };
};

// ── '해결됨' 검증 ──
const DONE_WORDS = /(했어요|했습니다|했어\b|했음|완료|끝났|끝냈|마쳤|제출했|제출 완료|올렸어|올렸습니다|공유했|업로드했|보냈어요|보냈습니다|드렸어요|드렸습니다|다 했)/;
const NOT_DONE = /(못\s?했|안\s?했|아직|할게|하겠|할 예정|예정이|까지\s?할|하려고|해야|\?|나요|했나|됐나|었나|대요|래요|다던데|했다고|했대|거의|얼추|대부분|\d+\s?%)/;
// "거의 다 했어요"처럼 끝났는지 애매한 말(담당자 본인) → '확인 필요(끝났는지)'
const ALMOST = /(거의\s?(다|끝|완성|완료)|얼추\s?(다|끝)|대부분\s?(했|끝))/;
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

// 업무 제목 낱말이 메시지에 하나라도 있는지(다른 업무의 완료 발언을 잘못 붙이지 않게)
const mentions = (content: string, title: string) => { const b = words(content); return words(title).some((w) => b.some((x) => x.includes(w))); };

// 후속 완료 확인(A57): AI가 '끝남'으로 붙이지 않았어도, 이번에 읽은 대화에서 담당자 본인이 그 업무를 가리켜 분명히 끝냈다고 말했으면 해결로.
// 서버가 다시 보는 조건은 '해결됨' 규칙과 같다(담당자 본인 + 분명한 완료 발언, 제목 낱말이 들어 있어야 함). 애매한 말은 따로 돌려준다.
export function followUpDone(assignee: string | null, title: string, after: string, messages: Map<string, MsgInfo>): { done: string[]; vague: string[] } {
  if (!assignee) return { done: [], vague: [] };
  const mine = [...messages.entries()].filter(([, m]) => m.senderMemberId === assignee && m.sentAt >= after && mentions(m.content, title));
  return {
    done: mine.filter(([, m]) => isCompletion(m.content, title)).map(([id]) => id),
    vague: mine.filter(([, m]) => ALMOST.test(m.content)).map(([id]) => id),
  };
}

export function verifyDone(evidenceIds: string[], assignee: string | null, taskTitle: string, messages: Map<string, MsgInfo>): string[] {
  if (!assignee) return [];
  return evidenceIds.filter((id) => {
    const m = messages.get(id);
    return !!m && m.senderMemberId === assignee && isCompletion(m.content, taskTitle);
  });
}

export function planApply(candidates: Candidate[], ctx: ApplyCtx): Plan {
  const plan: Plan = { topics: [], notes: [], extractions: [], proposals: [], clarifications: [], log: [], summary: { topics: 0, pending: 0, tasks: 0, decisions: 0, changes: 0, checks: 0 } };
  const topicIds = new Map<string, string>(); // 주제 참조 → 주제 ID
  const touchedTopics = new Set<string>();
  let asked = ctx.askedSoFar;

  const topicOf = (ref: string | null | undefined): string | null => {
    if (!ref) return null;
    if (ref.startsWith("existing:")) return ref.slice("existing:".length);
    return topicIds.get(ref) ?? null;
  };
  const askDone = (taskId: string) => {
    const askInChat = asked < MAX_CHAT_QUESTIONS;
    if (askInChat) asked++;
    const id = ctx.newId();
    plan.clarifications.push({ id, taskId, field: "done", reason: "vague_done", askInChat, options: [] });
    plan.log.push({ entity: "clarification", entityId: id, action: "create", before: null, after: { taskId, field: "done", reason: "vague_done" } });
  };
  const firstSender = (ids: string[]) => {
    const ms = ids.map((id) => ({ id, m: ctx.messages.get(id) })).filter((x) => x.m).sort((a, b) => a.m!.sentAt.localeCompare(b.m!.sentAt));
    return ms.find((x) => x.m!.senderMemberId)?.m!.senderMemberId ?? null;
  };
  const propose = (task: TaskState, after: Row, reason: string, evidence: string[]) => {
    const before: Row = {};
    if (after.assignee) before.assigneeUserId = task.assigneeUserId;
    if (after.due) before.due = task.due;
    if (after.title) before.title = task.title;
    if (after.status) before.status = task.status;
    if (after.requirements) before.requirements = task.requirements ?? null;
    plan.proposals.push({ id: ctx.newId(), taskId: task.id, before, after, reason: reason.slice(0, 200), evidence });
    plan.summary.changes++;
  };

  // 1) 주제(바로 반영): 새 주제는 한 번만 만들고, 논의 흐름은 메모로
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

  // 2) 쟁점·결정·미결정(후보). 주제는 이미 만들어 둔 ID로 붙여 둔다(승인하면 그 주제 아래에 나옴)
  for (const c of candidates.filter((x) => x.kind === "issue" || x.kind === "decision" || x.kind === "undecided")) {
    const topicId = topicOf(c.topicRef);
    const content = String(c.content.content ?? c.content.summary ?? "");
    const supersedesId = (c.content.supersedesId as string | null | undefined) ?? null;
    plan.extractions.push({ id: ctx.newId(), kind: c.kind as PendingKind, content: { content, summary: content, topicId, supersedesId }, evidence: c.evidenceMessageIds });
    plan.summary.decisions++;
  }

  // 3) 새 업무(후보) + 기존 업무와 비교
  for (const c of candidates.filter((x) => x.kind === "task")) {
    const topicId = topicOf(c.topicRef);
    const title = String(c.content.title);
    const assignee = (c.content.assigneeUserId as string | null) ?? null;
    // 담당으로 나온 이름이 대화에 있지만 팀원과 아직 연결되지 않았으면 그 이름을 남긴다(사람이 연결하면 담당자가 채워짐, 추측 연결 없음)
    const assigneeAlias = !assignee && /연결 안 된 이름/.test(String(c.content.assigneeNote ?? "")) ? String(c.content.assigneeName ?? "").slice(0, 50) || null : null;
    const sender = firstSender(c.evidenceMessageIds);
    const assignedBy = assignee ? (sender ?? null) : null;
    const assignedVia = assignee ? (sender && sender !== assignee ? "chat" : sender === assignee ? "self" : null) : null;
    let status = String(c.content.status ?? "planned");
    let doneEvidence: string[] = [];
    let vague = false;
    if (status === "done") {
      doneEvidence = verifyDone((c.content.doneEvidenceIds as string[]) ?? [], assignee, title, ctx.messages);
      if (!doneEvidence.length) { status = "planned"; vague = true; }
    }
    // AI가 끝남을 붙이지 않았을 때: 같은 대화에서 담당자 본인의 분명한 완료 발언이 그 뒤에 있으면 완료 후보, 애매하면 확인 필요 표시
    const firstAt = c.evidenceMessageIds.map((e) => ctx.messages.get(e)?.sentAt).filter(Boolean).sort()[0] ?? "";
    if (String(c.content.status ?? "planned") !== "done" && assignee) {
      const f = followUpDone(assignee, title, firstAt, ctx.messages);
      if (f.done.length) { status = "done"; doneEvidence = f.done; }
      else if (f.vague.length) vague = true;
    }
    const due = (c.content.due as string | null) ?? null;
    const requirements = (c.content.requirements as string | null | undefined) ?? null;
    const evidenceText = c.evidenceMessageIds.map((e) => ctx.messages.get(e)?.content ?? "").filter(Boolean);
    const compare: CompareResult = compareTaskCandidate(
      { title, requirements, assigneeId: assignee, assigneeName: (c.content.assigneeName as string | null) ?? null, due, uncertain: !assignee || !due || vague },
      ctx.compareTasks ?? [],
      evidenceText,
    );
    plan.extractions.push({
      id: ctx.newId(), kind: "task", evidence: c.evidenceMessageIds,
      content: {
        title, assigneeName: c.content.assigneeName ?? null, assigneeUserId: assignee, assigneeNote: c.content.assigneeNote ?? null, assigneeAlias, assignedBy, assignedVia,
        due, dueText: c.content.dueText ?? null, dueComputed: !!c.content.dueComputed, dueNote: c.content.dueNote ?? null,
        status, doneEvidenceIds: doneEvidence, doneVague: vague, requirements, topicId, compare,
      },
    });
    plan.summary.tasks++;
  }

  // 4) 기존 업무 바뀜(제안). 대화 속 이름이 팀원과 연결 안 됐으면 이름만 담아 두고, 승인할 때 사람이 팀원을 고른다
  for (const c of candidates.filter((x) => x.kind === "change")) {
    const task = ctx.existingTasks.get(String(c.content.taskId));
    if (!task) continue;
    const ch = c.content.changes as Record<string, { from?: unknown; to: unknown; toUserId?: string | null; computed?: boolean; doneEvidenceIds?: string[]; dueText?: string | null }>;
    const after: Row = {};
    if (ch.assignee && (ch.assignee.toUserId ?? null) !== task.assigneeUserId) {
      const sender = firstSender(c.evidenceMessageIds);
      const to = ch.assignee.toUserId ?? null;
      after.assignee = { from: ch.assignee.from ?? null, to: ch.assignee.to, toUserId: to, assignedBy: sender, assignedVia: to && sender ? (sender !== to ? "chat" : "self") : null };
    }
    if (ch.due && ch.due.to && ch.due.to !== task.due) after.due = { from: task.due, to: ch.due.to, computed: !!ch.due.computed, dueText: ch.due.dueText ?? null };
    if (ch.title && ch.title.to && ch.title.to !== task.title) after.title = { from: task.title, to: String(ch.title.to).slice(0, 100) };
    if (ch.requirements && ch.requirements.to && ch.requirements.to !== task.requirements) after.requirements = { from: task.requirements ?? null, to: String(ch.requirements.to).slice(0, 300) };
    if (ch.status && ch.status.to !== task.status) {
      if (ch.status.to === "done") {
        const owner = (after.assignee as { toUserId?: string | null } | undefined)?.toUserId ?? task.assigneeUserId;
        const ok = verifyDone(ch.status.doneEvidenceIds ?? c.evidenceMessageIds, owner, task.title, ctx.messages);
        if (ok.length) after.status = { from: task.status, to: "done", doneEvidenceIds: ok };
        else askDone(task.id);
      } else after.status = { from: task.status, to: ch.status.to };
    }
    if (Object.keys(after).length) propose(task, after, String(c.content.reason ?? "대화에서 바뀐 것으로 보여요"), c.evidenceMessageIds);
  }

  // 기존 업무 후속 완료 확인: 이번 대화에서 담당자 본인이 그 업무를 끝냈다고 분명히 말했는데 AI가 변경으로 넣지 않았으면 완료 제안(A57)
  const handled = new Set([...plan.proposals.map((u) => u.taskId), ...candidates.filter((x) => x.kind === "change").map((x) => String(x.content.taskId))]);
  const askedDone = new Set(plan.clarifications.map((x) => x.taskId));
  for (const task of ctx.existingTasks.values()) {
    if (handled.has(task.id) || task.status === "done" || !task.assigneeUserId) continue;
    const f = followUpDone(task.assigneeUserId, task.title, "", ctx.messages);
    if (f.done.length) propose(task, { status: { from: task.status, to: "done", doneEvidenceIds: f.done } }, "담당자가 끝냈다고 말했어요", f.done);
    else if (f.vague.length && !askedDone.has(task.id)) askDone(task.id);
  }

  plan.summary.topics = touchedTopics.size;
  plan.summary.pending = plan.extractions.length + plan.proposals.length;
  plan.summary.checks = plan.clarifications.length;
  return plan;
}

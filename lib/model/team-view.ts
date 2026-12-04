// 팀 현황(설계 §6) 화면 계산 함수: 대화 속 자료, 자료 붙이기, 바뀐 곳 강조, 기간 막대, 사람별 보기, 이니셜, 회의 안건(§4.7).
// 저장하지 않고 매번 계산한다. 외부 패키지·server-only 없음(테스트에서 바로 불러 씀).
import type { Board, BoardPeriod, BoardTask, Resource, TaskStatus } from "./board.ts";
import { daysUntil, weekTodo } from "./board.ts";
import type { Metro, Station } from "./metro.ts";

// ── 대화 속 자료(§6.6): 링크와 파일 이름만 글자로 모은다(파일은 저장하지 않음) ──
const URL_RE = /https?:\/\/[^\s<>"'()\[\]{}]+/gi;
const FILE_EXT = "pdf|pptx?|docx?|xlsx?|hwpx?|zip|png|jpe?g|gif|key|csv|txt|md|mp4|mov|psd|fig|ai";
const FILE_RE = new RegExp(`[\\p{L}\\p{N}_\\-.()\\[\\]]*[\\p{L}\\p{N}_\\-)\\]]\\.(?:${FILE_EXT})(?![\\p{L}\\p{N}])`, "giu");
// 카톡 Mac CSV의 파일 줄 머리("파일: 2MB ")
const FILE_HEAD = /^파일\s*:\s*(?:[\d.,]+\s?(?:[KMGT]?B|바이트)\s+)?/i;

export type MsgLike = { id: string; sentAt: string; sender: string; text: string };

export function extractResources(messages: MsgLike[]): Resource[] {
  const out: Resource[] = [];
  for (const m of messages) {
    const seen = new Set<string>();
    const urls = [...m.text.matchAll(URL_RE)].map((x) => x[0].replace(/[.,!?~]+$/, ""));
    for (const u of urls) {
      if (seen.has(u)) continue;
      seen.add(u);
      let label = u;
      try { const p = new URL(u); label = `${p.hostname}${p.pathname === "/" ? "" : p.pathname}`; } catch { /* 그대로 */ }
      out.push({ id: `${m.id}:${out.length}`, kind: "link", label: label.length > 60 ? `${label.slice(0, 59)}…` : label, url: u, messageId: m.id, sentAt: m.sentAt, sender: m.sender });
    }
    // 카톡 파일 줄("파일: 2MB 회의록 최종.pdf")은 머리 뒤 전체가 파일 이름(띄어쓰기 포함)
    if (FILE_HEAD.test(m.text)) {
      const whole = m.text.replace(FILE_HEAD, "").trim();
      if (new RegExp(`\\.(?:${FILE_EXT})$`, "i").test(whole) && whole.length <= 120 && !/\n/.test(whole)) {
        seen.add(whole);
        out.push({ id: `${m.id}:${out.length}`, kind: "file", label: whole, url: null, messageId: m.id, sentAt: m.sentAt, sender: m.sender });
        continue;
      }
    }
    const rest = m.text.replace(URL_RE, " ").replace(FILE_HEAD, "");
    for (const f of rest.matchAll(FILE_RE)) {
      const name = f[0].replace(/^[.\-_]+/, "");
      if (name.length < 3 || seen.has(name)) continue;
      seen.add(name);
      out.push({ id: `${m.id}:${out.length}`, kind: "file", label: name, url: null, messageId: m.id, sentAt: m.sentAt, sender: m.sender });
    }
  }
  return out.sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

// 자료를 역에 붙인다: 근거 메시지가 같으면 그 역(근거 속 자료), 아니면 근거 시각이 30분 안으로 가장 가까운 역(같은 대화 묶음 기준)
export const NEAR_MS = 30 * 60_000;
export type Attached = { byStation: Map<string, { r: Resource; near: boolean }[]>; byLine: Map<string, Resource[]>; loose: Resource[] };
export function attachResources(metro: Metro, resources: Resource[]): Attached {
  const byStation = new Map<string, { r: Resource; near: boolean }[]>();
  const byLine = new Map<string, Resource[]>();
  const loose: Resource[] = [];
  const stations = metro.lines.flatMap((l) => l.stations.map((s) => ({ s, line: l.key })));
  const add = (sid: string, line: string, r: Resource, near: boolean) => {
    byStation.set(sid, [...(byStation.get(sid) ?? []), { r, near }]);
    if (!(byLine.get(line) ?? []).some((x) => x.id === r.id)) byLine.set(line, [...(byLine.get(line) ?? []), r]);
  };
  for (const r of resources) {
    const direct = stations.filter((x) => x.s.evidence.some((e) => e.messageId === r.messageId));
    if (direct.length) { for (const d of direct) add(d.s.id, d.line, r, false); continue; }
    const t = Date.parse(r.sentAt);
    let best: { sid: string; line: string; gap: number } | null = null;
    for (const x of stations) for (const e of x.s.evidence) {
      const gap = Math.abs(Date.parse(e.sentAt) - t);
      if (gap <= NEAR_MS && (!best || gap < best.gap)) best = { sid: x.s.id, line: x.line, gap };
    }
    if (best) add(best.sid, best.line, r, true);
    else loose.push(r);
  }
  return { byStation, byLine, loose };
}

// ── 바뀐 곳 강조(§6.2): 서버가 준 "entity:id" → 노선도 역 ID ──
export function changedStations(metro: Metro, changed: string[] = []): { stations: Set<string>; lines: Set<string> } {
  const set = new Set(changed);
  const stations = new Set<string>();
  const lines = new Set<string>();
  for (const l of metro.lines) {
    if (l.topicId && set.has(`topic:${l.topicId}`)) lines.add(l.key);
    for (const s of l.stations) {
      const key = s.ref.entity === "topic" ? `topic:${s.ref.id}` : `${s.ref.entity}:${s.ref.id}`;
      if (set.has(key)) { stations.add(s.id); lines.add(l.key); }
    }
  }
  return { stations, lines };
}

// ── 프로젝트 기간 막대(§6.3) ──
export type PeriodView = { known: false } | { known: true; start: string; end: string; totalDays: number; elapsedDays: number; pct: number; left: number; state: "before" | "during" | "after" };
export function periodView(period: BoardPeriod | undefined, today: string): PeriodView {
  if (!period?.start || !period.end || !today) return { known: false };
  const total = Math.max(1, daysUntil(period.end, period.start));
  const el = daysUntil(today, period.start);
  const pct = Math.min(100, Math.max(0, (el / total) * 100));
  const left = daysUntil(period.end, today);
  return { known: true, start: period.start, end: period.end, totalDays: total, elapsedDays: el, pct, left, state: el < 0 ? "before" : left < 0 ? "after" : "during" };
}

// ── 이니셜: 세 글자 한글 이름은 이름 첫 글자(성은 겹치기 쉬워서), 그 밖은 첫 글자 ──
export function initial(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n) return "?";
  if (/^[가-힣]{3}$/.test(n)) return n[1];
  return n[0].toUpperCase();
}

// ── 사람별 보기(§6.5): 맡은 일과 상태만. 대화량·접속 기록·점수·순위 없음(팀 참여 순서 그대로) ──
// 참여 기록(P10): 행동만 센다 — 맡은 업무(끝남 포함), 결과물을 낸 업무(정시·지각), 결정 확인(본인 줄에만). 기록이 하나도 없으면 few
export type PersonRecord = { tasks: number; done: number; onTime: number; late: number; acks: number | null; few: boolean };
export type PersonRow = { userId: string | null; name: string; isMe: boolean; counts: Record<TaskStatus, number>; tasks: BoardTask[]; unlinked?: boolean; record?: PersonRecord };
const STATUS_ORDER: TaskStatus[] = ["needs_check", "in_progress", "planned", "done"];
export function peopleView(board: Pick<Board, "members" | "tasks" | "participation" | "myAcks">): PersonRow[] {
  const empty = (): Record<TaskStatus, number> => ({ planned: 0, in_progress: 0, done: 0, needs_check: 0 });
  const sortTasks = (ts: BoardTask[]) => [...ts].sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  const rows: PersonRow[] = board.members.map((m) => {
    const tasks = board.tasks.filter((t) => t.assignee?.userId === m.userId);
    const counts = empty();
    for (const t of tasks) counts[t.status]++;
    const sub = board.participation?.[m.userId] ?? { onTime: 0, late: 0 };
    const acks = m.isMe ? (board.myAcks ?? 0) : null;
    const record: PersonRecord = { tasks: tasks.length, done: counts.done, onTime: sub.onTime, late: sub.late, acks, few: tasks.length + sub.onTime + sub.late + (acks ?? 0) === 0 };
    return { userId: m.userId, name: m.name ?? "닉네임 없음", isMe: m.isMe, counts, tasks: sortTasks(tasks), record };
  });
  const noOwner = board.tasks.filter((t) => !t.assignee || !board.members.some((m) => m.userId === t.assignee!.userId));
  // 대화에 담당으로 나왔지만 팀원과 연결 안 된 이름은 그 이름으로 따로(연결하면 그 팀원 줄로 옮겨짐)
  for (const alias of [...new Set(noOwner.map((t) => t.assigneeAlias).filter((x): x is string => !!x))]) {
    const tasks = noOwner.filter((t) => t.assigneeAlias === alias);
    const counts = empty();
    for (const t of tasks) counts[t.status]++;
    rows.push({ userId: null, name: alias, isMe: false, counts, tasks: sortTasks(tasks), unlinked: true });
  }
  const none = noOwner.filter((t) => !t.assigneeAlias);
  if (none.length) {
    const counts = empty();
    for (const t of none) counts[t.status]++;
    rows.push({ userId: null, name: "담당 확인 필요", isMe: false, counts, tasks: sortTasks(none) });
  }
  return rows;
}

// ── 회의 안건 초안(§4.7): 실제 DB 항목(쟁점·확인 필요·마감 임박)으로만. 결정은 사람이 회의에서 한다 ──
export const AGENDA_SOON_DAYS = 3;
export function meetingAgenda(board: Pick<Board, "teamName" | "topics" | "tasks" | "decisions" | "clarifications">, today: string): { text: string; count: number } {
  const topicTitle = (id: string | null) => board.topics.find((p) => p.id === id)?.title ?? null;
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const issues = board.decisions.filter((d) => d.kind === "undecided");
  const checks = board.clarifications.filter((c) => c.status === "open");
  const soon = weekTodo(board.tasks, today).filter((t) => t.due !== null && daysUntil(t.due, today) <= AGENDA_SOON_DAYS);
  const lines: string[] = [`[${board.teamName} 회의 안건 초안] ${md(today)}`];
  let n = 0;
  if (issues.length) {
    lines.push("", "1. 정할 것(쟁점)");
    for (const d of issues) { n++; lines.push(`- ${d.content}${topicTitle(d.topicId) ? ` (${topicTitle(d.topicId)})` : ""}`); }
  }
  if (checks.length) {
    lines.push("", `${issues.length ? 2 : 1}. 확인이 필요한 것`);
    for (const c of checks) {
      n++;
      const what = c.field === "assignee" ? "담당자" : c.field === "due" ? "마감" : "끝났는지";
      lines.push(`- ${c.taskTitle}: ${what} 확인`);
    }
  }
  if (soon.length) {
    lines.push("", `${1 + (issues.length ? 1 : 0) + (checks.length ? 1 : 0)}. 마감이 다가온 일(${AGENDA_SOON_DAYS}일 안)`);
    for (const t of soon) {
      n++;
      const left = daysUntil(t.due!, today);
      lines.push(`- ${t.title}: ${md(t.due!)}${left < 0 ? ` 마감 지남` : left === 0 ? " 오늘 마감" : ` D-${left}`}, 담당 ${t.assignee?.name ?? "확인 필요"}`);
    }
  }
  if (!n) lines.push("", "정할 것, 확인할 것, 마감이 다가온 일이 없어요.");
  lines.push("", "※ 사이:다가 팀 현황에서 모은 초안이에요. 결정은 회의에서 함께 정해요.");
  return { text: lines.join("\n"), count: n };
}

// 역 하나를 고칠 때 쓰는 원래 항목 찾기
export type StationItem = {
  task: Board["tasks"][number] | null;
  decision: Board["decisions"][number] | null;
  note: { id: string; content: string; topicId: string } | null;
  topic: Board["topics"][number] | null;
};
export function stationItem(board: Pick<Board, "tasks" | "decisions" | "topics">, s: Station): StationItem {
  const out: StationItem = { task: null, decision: null, note: null, topic: null };
  if (s.ref.entity === "task") out.task = board.tasks.find((t) => t.id === s.ref.id) ?? null;
  else if (s.ref.entity === "decision") out.decision = board.decisions.find((d) => d.id === s.ref.id) ?? null;
  else if (s.ref.entity === "topic_note") {
    for (const p of board.topics) for (const n of p.notes ?? []) if (n.id === s.ref.id) out.note = { id: n.id, content: n.content, topicId: p.id };
  } else out.topic = board.topics.find((p) => p.id === s.ref.id) ?? null;
  return out;
}

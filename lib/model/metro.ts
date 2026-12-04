// 주제별 노선도(설계 §6.1) 데이터 모양. 팀 현황(Board)에서 매번 계산하고 저장하지 않는다(외부 패키지 없음, 테스트용).
// - 줄(MetroLine) = 주제 하나(주제 없이 정리된 항목은 마지막 줄 하나). 해결된 주제는 아래로.
// - 역(Station) = 논의 ●, 쟁점 ○, 결정 ◆, 바뀐 결정 ◇, 할 일 ▶(담당·D-day), 해결 ✔. 시각은 근거 메시지 중 가장 이른 것(없으면 만든 시각).
// - 연결(MetroLink) = 바뀐 결정 ◇ → 바뀌기 전 결정 ◆(점선).
// - 날짜 칸(days) = 역이 있는 날만 모은 것(빈 날은 건너뛰어 가로 길이를 줄임) + 오늘.
import type { Board, BoardDecision, BoardTask, EvidenceMsg, Provenance } from "./board.ts";
import { topicResolved } from "./board.ts";

export type StationKind = "discussion" | "issue" | "decision" | "changed" | "task" | "done";
export const STATION_LABEL: Record<StationKind, string> = { discussion: "논의", issue: "쟁점", decision: "결정", changed: "바뀐 결정", task: "할 일", done: "해결" };
export const STATION_GLYPH: Record<StationKind, string> = { discussion: "●", issue: "○", decision: "◆", changed: "◇", task: "▶", done: "✔" };

export type Station = {
  id: string;
  kind: StationKind;
  at: string;      // ISO
  day: string;     // 서울 날짜 YYYY-MM-DD
  label: string;   // 한 줄
  ref: { entity: "topic_note" | "topic" | "decision" | "task"; id: string };
  evidence: EvidenceMsg[];
  prov: Provenance;
  assignee?: string | null;
  due?: string | null;
  status?: string;
  supersedes?: string | null; // 바뀐 결정이면 바뀌기 전 결정의 역 ID
};
export type MetroLine = { key: string; topicId: string | null; title: string; resolved: boolean; stations: Station[] };
export type MetroLink = { from: string; to: string };
export type Metro = { lines: MetroLine[]; days: string[]; links: MetroLink[]; stationCount: number };

export const seoulDay = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 10);
const earliest = (ev: EvidenceMsg[], fallback: string) => ev.map((e) => e.sentAt).sort()[0] ?? fallback;

function decisionStation(d: BoardDecision): Station {
  const kind: StationKind = d.kind === "undecided" ? "issue" : d.supersedesId ? "changed" : "decision";
  const at = earliest(d.evidence, d.createdAt);
  return { id: `d:${d.id}`, kind, at, day: seoulDay(at), label: d.content, ref: { entity: "decision", id: d.id }, evidence: d.evidence, prov: d, supersedes: d.supersedesId ? `d:${d.supersedesId}` : null };
}

function taskStation(t: BoardTask): Station {
  const done = t.status === "done";
  const at = done ? earliest(t.doneEvidence, earliest(t.evidence, t.createdAt)) : earliest(t.evidence, t.createdAt);
  return {
    id: `t:${t.id}`, kind: done ? "done" : "task", at, day: seoulDay(at), label: t.title, ref: { entity: "task", id: t.id },
    evidence: done && t.doneEvidence.length ? t.doneEvidence : t.evidence, prov: t, assignee: t.assignee?.name ?? null, due: t.due, status: t.status,
  };
}

export function buildMetro(board: Pick<Board, "topics" | "tasks" | "decisions">, today: string): Metro {
  const lines: MetroLine[] = [];
  const byTopic = (id: string | null) => ({
    tasks: board.tasks.filter((t) => t.topicId === id),
    decisions: board.decisions.filter((d) => d.topicId === id),
  });
  for (const p of board.topics) {
    const { tasks, decisions } = byTopic(p.id);
    const notes: Station[] = (p.notes?.length ? p.notes : p.discussion ? [{ id: p.id, content: p.discussion, at: earliest(p.evidence, p.createdAt), evidence: p.evidence }] : []).map((n) => ({
      id: `n:${n.id}`, kind: "discussion", at: n.at, day: seoulDay(n.at), label: n.content, ref: p.notes?.length ? { entity: "topic_note", id: n.id } : { entity: "topic", id: p.id }, evidence: n.evidence, prov: p,
    }));
    const stations = [...notes, ...decisions.map(decisionStation), ...tasks.map(taskStation)];
    if (stations.length) lines.push({ key: p.id, topicId: p.id, title: p.title, resolved: topicResolved(p.id, tasks, decisions), stations }); // 빈 주제 줄은 그리지 않음
  }
  const loose = byTopic(null);
  if (loose.tasks.length || loose.decisions.length) {
    lines.push({ key: "loose", topicId: null, title: "주제 없이 정리된 항목", resolved: false, stations: [...loose.decisions.map(decisionStation), ...loose.tasks.map(taskStation)] });
  }
  for (const l of lines) l.stations.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  // 해결된 주제는 아래로, 그 안에서는 최근에 움직인 주제가 위로
  const lastAt = (l: MetroLine) => l.stations.at(-1)?.at ?? "";
  lines.sort((a, b) => Number(a.resolved) - Number(b.resolved) || Number(a.topicId === null) - Number(b.topicId === null) || lastAt(b).localeCompare(lastAt(a)));
  const all = lines.flatMap((l) => l.stations);
  const days = [...new Set([...all.map((s) => s.day), today].filter(Boolean))].sort();
  const ids = new Set(all.map((s) => s.id));
  const links = all.filter((s) => s.supersedes && ids.has(s.supersedes)).map((s) => ({ from: s.supersedes!, to: s.id }));
  return { lines, days, links, stationCount: all.length };
}

// 화면 읽기 프로그램·'목록으로 보기'용 한 줄 글
export function stationText(s: Station, today: string): string {
  const date = `${Number(s.day.slice(5, 7))}월 ${Number(s.day.slice(8, 10))}일`;
  let extra = "";
  if (s.kind === "task") {
    const who = s.assignee ? `담당 ${s.assignee}` : "담당 확인 필요";
    const due = s.due ? `마감 ${Number(s.due.slice(5, 7))}월 ${Number(s.due.slice(8, 10))}일${dday(s.due, today) ? `(${dday(s.due, today)})` : ""}` : "마감 확인 필요";
    extra = `, ${who}, ${due}`;
  }
  if (s.kind === "done" && s.assignee) extra = `, ${s.assignee}`;
  return `${date} ${STATION_LABEL[s.kind]}: ${s.label}${extra}`;
}

export function dday(due: string, today: string): string {
  if (!today) return "";
  const n = Math.round((new Date(`${due}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000);
  return n === 0 ? "오늘" : n > 0 ? `D-${n}` : `D+${-n}`;
}

// 점검용: 주제 n개 × 역 m개 가짜 노선도(같은 Board 모양)
export function stressBoard(topicsN: number, stationsN: number, start = "2026-11-02"): Pick<Board, "topics" | "tasks" | "decisions"> {
  const prov = { origin: "ai" as const, uploadId: "U", editedBy: null, editedAt: null };
  const at = (i: number) => new Date(new Date(`${start}T10:00:00+09:00`).getTime() + i * 86_400_000 * 0.9).toISOString();
  const names = ["김하늘", "박서준", "이도윤", "최유나", "정민재"];
  const topics: Board["topics"] = [], tasks: Board["tasks"] = [], decisions: Board["decisions"] = [];
  let k = 0;
  for (let p = 0; p < topicsN; p++) {
    const id = `P${p}`;
    const notes = [] as NonNullable<Board["topics"][number]["notes"]>;
    for (let i = 0; i < Math.ceil(stationsN / topicsN); i++, k++) {
      const when = at((p * 2 + i * 3) % 30);
      const kind = (p + i) % 5;
      if (kind === 0) notes.push({ id: `N${k}`, content: `주제 ${p + 1}의 논의 ${i + 1}`, at: when, evidence: [] });
      else if (kind === 1) decisions.push({ ...prov, id: `D${k}`, topicId: id, kind: "undecided", content: `쟁점 ${p + 1}-${i + 1}`, evidence: [], createdAt: when });
      else if (kind === 2) decisions.push({ ...prov, id: `D${k}`, topicId: id, kind: "decided", content: `결정 ${p + 1}-${i + 1}`, evidence: [], createdAt: when, supersedesId: i > 2 ? decisions.find((d) => d.topicId === id && d.kind === "decided")?.id ?? null : null });
      else tasks.push({ ...prov, id: `T${k}`, topicId: id, title: `할 일 ${p + 1}-${i + 1}`, assignee: { userId: `u${k % 5}`, name: names[k % 5] }, assignedBy: null, due: when.slice(0, 10), dueComputed: false, status: kind === 4 ? "done" : "planned", evidence: [], doneEvidence: [], createdAt: when });
      if (k + 1 >= stationsN) break;
    }
    topics.push({ ...prov, id, title: `주제 ${p + 1}: ${["설문", "발표", "조사", "인터뷰", "보고서", "디자인", "회의", "예산", "홍보", "정리"][p % 10]}`, discussion: "", notes, evidence: [], createdAt: at(p) });
  }
  return { topics, tasks, decisions };
}

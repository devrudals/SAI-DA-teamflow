// 새 업무 후보 ↔ 기존 업무 비교(B안 src/analysis/compare.js를 이 저장소 구조로 다시 씀). 외부 호출·server-only 없음(테스트용).
// 점수: 낱말(두 글자 이상)과 두 글자 묶음의 겹침(Jaccard) → 제목 0.50·내용 0.38·담당 0.07·마감 0.05.
// 0.16 이상이면 '겹칠 수 있음', 상위 5개만. 비교는 참고 제안이라 업무를 만들거나 고치지 않는다(사람이 승인해야 반영).

export const DUPLICATE_THRESHOLD = 0.16;
const CONFIDENT = 0.32;
const TOP = 5;

export function normalize(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("ko-KR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const tokenSet = (v: unknown) => new Set(normalize(v).split(" ").filter((t) => t.length > 1));

function bigramSet(v: unknown) {
  const compact = normalize(v).replace(/\s/g, "");
  const out = new Set<string>();
  for (let i = 0; i < compact.length - 1; i++) out.add(compact.slice(i, i + 2));
  return out;
}

function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
}

export const textSimilarity = (a: unknown, b: unknown) => 0.55 * jaccard(tokenSet(a), tokenSet(b)) + 0.45 * jaccard(bigramSet(a), bigramSet(b));

// 후보(새 업무). 담당은 팀원 ID(연결된 경우)와 대화 속 이름, 마감은 YYYY-MM-DD
export type CompareItem = {
  title: string;
  details?: string | null;
  requirements?: string | null;
  assigneeId?: string | null;
  assigneeName?: string | null;
  due?: string | null;
  uncertain?: boolean; // 담당·마감 확인 필요 등
};
export type CompareTask = {
  id: string;
  title: string;
  description?: string | null;
  requirements?: string | null;
  assigneeId?: string | null;
  assigneeName?: string | null;
  due?: string | null;
  status?: string;
};
export type Match = {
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
export type Changes = {
  assignee: { changed: boolean; from: string | null; to: string | null };
  due: { changed: boolean; from: string | null; to: string | null };
  title: { changed: boolean; from: string; to: string };
  requirements: { changed: boolean; from: string | null; to: string | null };
};
export type CompareResult = { type: "new_candidate" | "possible_duplicate"; uncertain: boolean; candidates: Match[]; bestMatch: Match | null; changes: Changes | null };

// B안은 마감을 시각(ISO)으로 비교했다. 이 저장소의 마감은 날짜(YYYY-MM-DD)라 날짜 그대로 비교한다
const sameDay = (a?: string | null, b?: string | null) => !!a && !!b && a.slice(0, 10) === b.slice(0, 10);

export function compareTaskCandidate(item: CompareItem, tasks: CompareTask[], evidence: string[] = []): CompareResult {
  const source = [item.details, item.requirements, ...evidence].filter(Boolean).join(" ");
  const title = item.title || source;
  const candidates = tasks.map((t): Match => {
    const existingText = [t.description, t.requirements].filter(Boolean).join(" ");
    const titleScore = textSimilarity(title, t.title);
    const contentScore = textSimilarity(source, `${t.title} ${existingText}`);
    const sameAssignee = !!item.assigneeId && !!t.assigneeId && item.assigneeId === t.assigneeId;
    const assigneeSignal = sameAssignee ? 1 : item.assigneeName && t.assigneeName ? (normalize(item.assigneeName) === normalize(t.assigneeName) ? 0.8 : 0.25) : 0.4;
    const dueSignal = sameDay(item.due, t.due) ? 1 : item.due && t.due ? 0.35 : 0.4;
    const score = Math.min(1, 0.5 * titleScore + 0.38 * contentScore + 0.07 * assigneeSignal + 0.05 * dueSignal);
    const reasons: string[] = [];
    if (titleScore >= 0.2) reasons.push("업무 제목과 후보 내용에 공통 표현이 있어요.");
    if (contentScore >= 0.18) reasons.push("설명·수행 조건·근거 원문에서 내용이 겹쳐요.");
    if (item.assigneeName && t.assigneeName && normalize(item.assigneeName) !== normalize(t.assigneeName)) reasons.push("담당자가 바뀌었을 수 있어요.");
    if (item.due && t.due && !sameDay(item.due, t.due)) reasons.push("마감이 바뀌었을 수 있어요.");
    if (item.requirements && t.requirements && textSimilarity(item.requirements, t.requirements) < 0.25) reasons.push("수행 조건이 달라졌거나 표현이 달라 확인이 필요해요.");
    return {
      taskId: t.id, title: t.title, requirements: t.requirements ?? null, assigneeId: t.assigneeId ?? null, assigneeName: t.assigneeName ?? null,
      due: t.due ?? null, status: t.status ?? null, score: Number(score.toFixed(3)), possibleDuplicate: score >= DUPLICATE_THRESHOLD, reasons,
    };
  }).sort((a, b) => b.score - a.score).slice(0, TOP);

  const best = candidates[0] ?? null;
  const dup = !!best && best.score >= DUPLICATE_THRESHOLD;
  const uncertain = !best || best.score < CONFIDENT || !!item.uncertain;
  // 바뀐 칸: 후보에 값이 있고 기존 업무와 다를 때만 '바뀜'(후보에 없는 값으로 기존 값을 지우지 않는다)
  const changes: Changes | null = dup ? {
    assignee: item.assigneeId || item.assigneeName
      ? { changed: item.assigneeId ? item.assigneeId !== best.assigneeId : normalize(item.assigneeName) !== normalize(best.assigneeName), from: best.assigneeName, to: item.assigneeName ?? null }
      : { changed: false, from: best.assigneeName, to: null },
    due: item.due ? { changed: !sameDay(item.due, best.due), from: best.due, to: item.due } : { changed: false, from: best.due, to: null },
    title: { changed: normalize(item.title) !== normalize(best.title), from: best.title, to: item.title },
    requirements: item.requirements
      ? { changed: !best.requirements || textSimilarity(item.requirements, best.requirements) < 0.82, from: best.requirements, to: item.requirements }
      : { changed: false, from: best.requirements, to: null },
  } : null;
  return { type: dup ? "possible_duplicate" : "new_candidate", uncertain, candidates, bestMatch: best, changes };
}

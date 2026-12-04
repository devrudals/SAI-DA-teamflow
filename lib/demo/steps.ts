// /demo '따라 보는 시연'(P13): 하늘(김하늘)의 사용자 흐름을 20단계로 나눈 목록. 외부 호출·브라우저 API 없음(테스트에서 바로 씀).
// - 단계마다 id, 장(chapter), 자막, 대표 대상(data-demo-target), 대표 행동, 행동 목록(acts), 자동 재생 때 머무는 시간(ms).
// - 행동(act)은 커서가 대상으로 가서 누르기(click)·글쓰기(type)·끌어 놓기(drag)·기다리기(wait)·보기(view)를 한 뒤 apply로 시연 상태를 바꾼다.
// - 시연 상태는 '1번부터 n번 단계까지 모든 행동의 apply를 차례로 적용한 결과'로 계산한다(flowAt). 그래서 ←로 돌아가도 같은 화면이 된다.
// - 예전 8장면(SCENES)은 화면 분기용 scene 값으로 남고, 위쪽 진행 막대는 장(7개) + 단계 n/N을 보여 준다. /tour의 ?scene=N은 SCENE_TO_STEP.
import { DEMO_LETTER_TEXT, DEMO_START, type DemoReviewDecision, type DemoState } from "./scenario.ts";

export type Page = "home" | "team" | "letters";
export type Tone = "soft" | "polite" | "concise";

export type FlowState = DemoState & {
  page: Page;
  giving: boolean; // 사이다 화면의 건네기 칸이 열림
  dropped: boolean; // 예시 파일을 사이다에게 건넴
  teamView: "metro" | "people";
  station: string | null; // 열린 역 상세(t:업무 ID)
  subLink: string; // 역 상세 제출 칸에 쓴 링크
  chatText: string; // 사이다 입력칸
  asked: boolean; // "내가 제출 안 한 결과물은?"을 보냄
  letter: { on: boolean; to: string | null; tone: Tone; drafted: boolean; confirm: boolean; sent: boolean };
  celebrate: number; // 늘어날 때마다 축하 기포
  done: boolean; // 끝 카드
};

export const FLOW_START: FlowState = {
  ...DEMO_START,
  page: "home",
  giving: false,
  dropped: false,
  teamView: "metro",
  station: null,
  subLink: "",
  chatText: "",
  asked: false,
  letter: { on: false, to: null, tone: "soft", drafted: false, confirm: false, sent: false },
  celebrate: 0,
  done: false,
};

export type ActKind = "click" | "type" | "drag" | "wait" | "view";
export type Act = {
  kind: ActKind;
  target?: string; // data-demo-target 이름
  to?: string; // drag: 놓을 곳
  label?: string; // drag: 끌고 가는 카드 글
  text?: string; // type: 쓸 글
  field?: "chat" | "sub"; // type: 어느 칸
  ms?: number; // wait: 기다리는 시간
  fx?: string; // 같은 동작을 마우스로 눌렀을 때 이 단계로 넘어가게 하는 이름
  apply?: (s: FlowState) => FlowState;
};
export type Step = {
  id: string;
  chapter: number; // 0부터(CHAPTERS의 위치)
  caption: string;
  target: string; // 대표 대상(첫 행동의 대상)
  action: ActKind; // 대표 행동
  acts: Act[];
  ms: number; // 자동 재생: 이 단계가 끝난 뒤 다음 단계까지 기다리는 시간
};

export const CHAPTERS = ["대화 건네기", "바로 정리된 것", "비교·승인", "결과물 제출", "바뀐 결정 확인", "마음의 편지", "마무리"] as const;
export const SUBMIT_LINK = "https://docs.google.com/forms/d/e/saida-survey-v2/viewform";
export const ASK_TEXT = "내가 제출 안 한 결과물은?";

const set = (patch: Partial<FlowState>) => (s: FlowState): FlowState => ({ ...s, ...patch });
const letter = (patch: Partial<FlowState["letter"]>) => (s: FlowState): FlowState => ({ ...s, letter: { ...s.letter, ...patch } });
const review = (id: string, d: DemoReviewDecision) => (s: FlowState): FlowState => ({ ...s, reviews: { ...s.reviews, [id]: d } });

type Def = Omit<Step, "target" | "action">;
const DEFS: Def[] = [
  // 1장 대화 건네기
  { id: "hello", chapter: 0, caption: "하늘은 단톡방 대화를 내보내 사이다에게 건네요", ms: 3500,
    acts: [{ kind: "view", target: "saida" }] },
  { id: "give", chapter: 0, caption: "하늘이 [대화 파일 건네기]를 누르고 대화 파일을 사이다에게 끌어다 놓아요", ms: 1200,
    acts: [
      { kind: "click", target: "give", fx: "give", apply: set({ giving: true }) },
      { kind: "drag", target: "demo-file", to: "saida", label: "sample-team-chat.csv", apply: set({ dropped: true }) },
    ] },
  { id: "analyze", chapter: 0, caption: "사이다가 읽기 → 중복 거르기 → 민감 정보 가리기 → 주제 묶기 → 정리를 차례로 해요", ms: 2500,
    acts: [
      { kind: "wait", ms: 0, apply: set({ scene: 1 }) },
      { kind: "wait", ms: 5600 },
      { kind: "view", target: "summary", apply: set({ scene: 2, giving: false }) },
    ] },
  // 2장 바로 정리된 것
  { id: "metro", chapter: 1, caption: "하늘이 [팀 현황]을 열어요. 논의 흐름은 바로 정리돼 노선도에 새 역이 생겨요", ms: 4500,
    acts: [
      { kind: "click", target: "nav-team", apply: set({ page: "team", teamView: "metro", station: null }) },
      { kind: "view", target: "metro-new" },
    ] },
  { id: "pending", chapter: 1, caption: "업무·결정은 아직 팀 현황에 없어요. 하늘이 '반영 대기 2개'를 확인하러 가요", ms: 3000,
    acts: [
      { kind: "view", target: "pending-note" },
      { kind: "click", target: "pending-go", apply: set({ page: "home", scene: 3 }) },
    ] },
  // 3장 비교·승인
  { id: "compare", chapter: 2, caption: "사이다가 비슷한 기존 업무를 찾아, 바뀐 칸(마감·수행 조건)만 골라 보여 줘요", ms: 5000,
    acts: [{ kind: "view", target: "review-match" }] },
  { id: "approve", chapter: 2, caption: "하늘이 [반영]을 누르면 고른 칸만 기존 업무에 들어가요. 팀 현황에 '방금 승인'이 붙어요", ms: 4000,
    acts: [
      { kind: "click", target: "review-approve", fx: "review", apply: review("DX-1", { action: "approve", mode: "merge", fields: ["due", "requirements"] }) },
      { kind: "view", target: "just-approved|board-summary" },
    ] },
  { id: "quick", chapter: 2, caption: "남은 후보는 겹침·빈칸이 없어서 [한 번에 반영]으로 끝내요", ms: 3000,
    acts: [{ kind: "click", target: "review-quick", fx: "quick", apply: review("DX-2", { action: "approve", mode: "new" }) }] },
  // 4장 결과물 제출
  { id: "station", chapter: 3, caption: "하늘이 노선도에서 '설문조사 문항 초안 작성' 역을 눌러 수행 조건을 봐요", ms: 3500,
    acts: [
      { kind: "click", target: "nav-team", apply: set({ page: "team", scene: 4, teamView: "metro", station: null }) },
      { kind: "click", target: "st-TK-01", apply: set({ station: "t:TK-01" }) },
    ] },
  { id: "submit", chapter: 3, caption: "하늘이 결과물 링크를 내면 정시·지각은 서버가 판정해요", ms: 4000,
    acts: [
      { kind: "type", target: "sub-input", field: "sub", text: SUBMIT_LINK, apply: set({ subLink: SUBMIT_LINK }) },
      { kind: "click", target: "sub-submit", fx: "submit", apply: set({ submitted: true, subLink: "" }) },
      { kind: "view", target: "sub-history" },
    ] },
  { id: "markdone", chapter: 3, caption: "제출해도 '끝남'은 자동이 아니에요. 사이다가 물으면 하늘이 직접 바꿔요", ms: 4000,
    acts: [
      { kind: "click", target: "station-close", apply: set({ station: null }) },
      { kind: "click", target: "nav-home", apply: set({ page: "home" }) },
      { kind: "view", target: "submit-card" },
      { kind: "click", target: "ask-done", fx: "done", apply: (s) => ({ ...s, markedDone: true, celebrate: s.celebrate + 1 }) },
    ] },
  { id: "ask", chapter: 3, caption: "하늘이 사이다에게 '내가 제출 안 한 결과물은?'이라고 물어요", ms: 4500,
    acts: [
      { kind: "type", target: "chat-input", field: "chat", text: ASK_TEXT, apply: set({ chatText: ASK_TEXT }) },
      { kind: "click", target: "chat-send", fx: "ask", apply: set({ asked: true, chatText: "" }) },
      { kind: "view", target: "ask-answer" },
    ] },
  // 5장 바뀐 결정 확인
  { id: "ack", chapter: 4, caption: "정기 회의가 수요일 저녁 9시로 바뀌었어요. 하늘이 [확인했어요]를 눌러요. 누가 안 눌렀는지는 보이지 않아요", ms: 4500,
    acts: [
      { kind: "view", target: "ack-card", apply: set({ scene: 5 }) },
      { kind: "click", target: "ack-btn", fx: "ack", apply: set({ acked: true }) },
    ] },
  // 6장 마음의 편지
  { id: "letter", chapter: 5, caption: "하늘이 [하기 어려운 말 전하기]로 편지 모드에 들어가요", ms: 2500,
    acts: [{ kind: "click", target: "letter-btn", fx: "letter", apply: (s) => ({ ...s, scene: 6, letter: { ...s.letter, on: true } }) }] },
  { id: "write", chapter: 5, caption: "하늘이 직접 하기 어려운 말을 털어놓고, 받는 사람(이도윤)과 말투(부드럽게)를 골라요", ms: 3000,
    acts: [
      { kind: "type", target: "chat-input", field: "chat", text: DEMO_LETTER_TEXT, apply: set({ chatText: DEMO_LETTER_TEXT }) },
      { kind: "click", target: "to-m3", apply: letter({ to: "m3" }) },
      { kind: "click", target: "tone-soft", apply: letter({ tone: "soft" }) },
    ] },
  { id: "soften", chapter: 5, caption: "사이다가 말을 다듬어 순화문과 바뀐 부분을 보여 줘요", ms: 5000,
    acts: [
      { kind: "click", target: "chat-send", fx: "draft", apply: (s) => ({ ...s, chatText: "", letter: { ...s.letter, drafted: true } }) },
      { kind: "view", target: "letter-changes" },
    ] },
  { id: "send", chapter: 5, caption: "하늘이 익명인지 확인하고 [보내기]를 눌러요", ms: 3000,
    acts: [
      { kind: "view", target: "letter-anon" },
      { kind: "click", target: "letter-send", fx: "confirm", apply: letter({ confirm: true }) },
      { kind: "click", target: "letter-confirm", fx: "send", apply: (s) => ({ ...s, celebrate: s.celebrate + 1, letter: { ...s.letter, confirm: false, sent: true, on: false } }) },
    ] },
  { id: "inbox", chapter: 5, caption: "도윤에게는 이름 없이, 다듬어진 말만 가요", ms: 5000,
    acts: [
      { kind: "click", target: "nav-letters", apply: set({ page: "letters" }) },
      { kind: "view", target: "received-letter" },
    ] },
  // 7장 마무리
  { id: "people", chapter: 6, caption: "하늘이 [팀 현황] → [사람별]을 봐요. 대화량이 아니라 한 일로 보여요", ms: 5000,
    acts: [
      { kind: "click", target: "nav-team", apply: set({ page: "team", scene: 7, teamView: "metro", station: null }) },
      { kind: "click", target: "tab-people", apply: set({ teamView: "people" }) },
      { kind: "view", target: "people-list" },
    ] },
  { id: "end", chapter: 6, caption: "흩어진 대화는 잇고, 못다 한 말은 전하다", ms: 0,
    acts: [
      { kind: "click", target: "nav-home", apply: set({ page: "home" }) },
      { kind: "view", target: "end-card", apply: (s) => ({ ...s, done: true, celebrate: s.celebrate + 1 }) },
    ] },
];

export const STEPS: Step[] = DEFS.map((d) => ({ ...d, target: d.acts.find((a) => a.target)?.target ?? "", action: d.acts.find((a) => a.kind !== "wait")?.kind ?? "wait" }));
export const STEP_COUNT = STEPS.length;

// 예전 장면 번호(/tour의 ?scene=N) → 그 장의 첫 단계(1부터)
export const SCENE_TO_STEP: Record<number, number> = { 0: 1, 1: 3, 2: 4, 3: 6, 4: 9, 5: 13, 6: 14, 7: 19 };

// 1번부터 n번 단계까지(+ n+1번 단계의 앞 part개 행동) 적용한 시연 상태
export function flowAt(n: number, part = 0): FlowState {
  let s = FLOW_START;
  const last = Math.max(0, Math.min(STEP_COUNT, n));
  for (let i = 0; i < last; i++) for (const a of STEPS[i].acts) if (a.apply) s = a.apply(s);
  if (part > 0 && last < STEP_COUNT) for (const a of STEPS[last].acts.slice(0, part)) if (a.apply) s = a.apply(s);
  return s;
}

// 마우스로 시연 버튼을 눌렀을 때: 다음 단계에 같은 동작(fx)이 있으면 그 단계로 넘어간다(없으면 무시)
export function stepForFx(fx: string, n: number): number | null {
  const next = STEPS[n];
  return next && next.acts.some((a) => a.fx === fx) ? n + 1 : null;
}

// 자동 재생 예상 시간(애니메이션 제외 대기 + wait 행동). 실제 시간은 커서 이동·타이핑이 더해진다
export const AUTO_DWELL_MS = STEPS.reduce((t, s) => t + s.ms + s.acts.reduce((u, a) => u + (a.kind === "wait" ? a.ms ?? 0 : 0), 0), 0);

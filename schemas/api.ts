// API 입력 검증 스키마. ID는 DB 키와 같은 UUID(6단계에서 좁힘).
import { z } from "zod";

export const IdSchema = z.uuid({ error: "ID 형식이 올바르지 않아요." });

const DateSchema = z.iso.date({ error: "날짜는 YYYY-MM-DD 형식이어야 해요." });
const Hour = z.number().int().min(0).max(23);

export const IdParams = z.object({ id: IdSchema });
export const TaskParams = z.object({ id: IdSchema, taskId: IdSchema });

// 결과물 제출(P9): https 링크만, 2,000자 이하(형식은 서버가 lib/model/submission.ts로 다시 확인)
export const SubmitLinkBody = z.object({ url: z.string({ error: "링크를 입력해 주세요." }).max(2000, "링크는 2,000자까지예요.") });

// 인증
// 추가 동의 요청은 정해진 동의항목만(지금은 카카오톡 메시지 전송)
export const KakaoLoginQuery = z.object({
  scope: z.enum(["talk_message"]).optional(),
  next: z.string().max(200).regex(/^\/(?!\/)[A-Za-z0-9/_?=&.-]*$/, "돌아갈 경로가 올바르지 않아요.").optional(),
});

export const KakaoCallbackQuery = z.object({
  code: z.string().min(1, "인가 코드(code)가 없어요.").max(512).optional(),
  state: z.string().min(1).max(256).optional(),
  error: z.string().max(100).optional(),
  error_description: z.string().max(500).optional(),
}).refine((q) => q.code || q.error, { message: "code 또는 error 값이 필요해요." });

// 팀
export const CreateTeamBody = z
  .object({
    name: z.string().trim().min(1, "팀 이름을 입력해 주세요.").max(40, "팀 이름은 40자까지예요."),
    startDate: DateSchema,
    endDate: DateSchema,
  })
  .refine((b) => b.startDate <= b.endDate, { message: "종료일이 시작일보다 빨라요.", path: ["endDate"] });

export const JoinTeamBody = z.object({
  inviteCode: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/, "초대 코드 형식이 올바르지 않아요."),
});

export const InviteBody = z.object({ rotate: z.boolean().optional() }).optional();

export const MemberRoleBody = z.object({ userId: IdSchema, role: z.literal("leader", { error: "지금은 팀장 지정만 할 수 있어요." }) });

export const DeleteTeamBody = z.object({ confirmName: z.string().max(40) });

export const DeleteMeBody = z.object({ confirm: z.literal(true, { error: "삭제 내용을 확인했다는 표시가 필요해요." }) });

export const ConsentBody = z.object({
  consent: z.boolean({ error: "consent는 true 또는 false여야 해요." }),
});

// 업로드·분석
export const UPLOAD_EXTENSIONS = [".txt", ".md", ".csv"] as const; // csv: 카카오톡 Mac 내보내기(사용자 결정으로 추가)

export const MappingBody = z.object({
  mappings: z
    .array(z.object({ chatName: z.string().min(1).max(100), memberId: IdSchema.nullable() }))
    .min(1, "연결할 이름이 하나 이상 있어야 해요.")
    .max(200),
});

// 반영 대기 후보 결정(P8): [반영]=approve, [고쳐서 반영]=edit, [무시]=reject. target이 merge면 기존 업무에 합치고(fields로 반영할 칸을 고름), new나 없으면 새 업무
const MergeTarget = z.union([
  z.object({ mode: z.literal("new") }),
  z.object({ mode: z.literal("merge"), taskId: IdSchema, fields: z.array(z.enum(["title", "assignee", "due", "requirements", "status"])).max(5).optional() }),
]);
export const ExtractionDecisionBody = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve"), target: MergeTarget.optional() }),
  z.object({ decision: z.literal("reject") }),
  z.object({
    decision: z.literal("edit"),
    edited: z.record(z.string(), z.union([z.string().max(2000), z.null()])),
    target: MergeTarget.optional(),
  }),
], { error: "decision은 approve, reject, edit 중 하나여야 해요." });

// [한 번에 반영]: 서버가 겹침·빈칸 없는 것만 다시 골라 반영
export const ApproveManyBody = z.object({
  extractions: z.array(IdSchema).max(100).default([]),
  proposals: z.array(IdSchema).max(100).default([]),
});

// 업무·결정
export const TaskStatusSchema = z.enum(["planned", "in_progress", "done", "needs_check"]);

export const TasksQuery = z.object({ status: TaskStatusSchema.optional() });

export const PatchTaskBody = z.object({
  taskId: IdSchema,
  changes: z
    .object({
      title: z.string().trim().min(1).max(100).optional(),
      assigneeId: IdSchema.nullable().optional(),
      due: DateSchema.nullable().optional(),
      status: TaskStatusSchema.optional(),
    })
    .refine((c) => Object.keys(c).length > 0, { message: "바꿀 항목이 하나 이상 있어야 해요." }),
});

export const DecisionsQuery = z.object({
  kind: z.enum(["decided", "undecided"]).optional(),
  from: DateSchema.optional(),
  to: DateSchema.optional(),
});

export const ProposalDecisionBody = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve") }),
  z.object({ decision: z.literal("reject") }),
  z.object({ decision: z.literal("edit"), edited: z.record(z.string(), z.union([z.string().max(2000), z.null()])) }),
], { error: "decision은 approve, reject, edit 중 하나여야 해요." });

// 편지
export const LetterDraftBody = z.object({
  teamId: IdSchema,
  text: z.string().trim().min(1, "하고 싶은 말을 입력해 주세요.").max(1000, "1,000자까지 쓸 수 있어요."),
  recipient: z.discriminatedUnion("type", [
    z.object({ type: z.literal("member"), memberId: IdSchema }),
    z.object({ type: z.literal("team") }),
  ], { error: "받는 사람(recipient)은 팀원(member) 또는 팀 전체(team)여야 해요." }),
  anonymous: z.boolean().default(true), // 익명이 기본
  tone: z.enum(["soft", "polite", "concise"]).default("soft"), // 말투(P10), 기본 부드럽게
});

// 다시 다듬기(P10): 말투만 바꿔 다시 부를 수 있다. 본문이 없으면 부드럽게
export const ResoftenBody = z.object({ tone: z.enum(["soft", "polite", "concise"]).default("soft") });

// 교수님께 보낼 글(P10): 앱에서 보내지 않고 순화본만 돌려준다. 원문·순화본 모두 저장하지 않는다
export const ProfessorRewriteBody = z.object({
  teamId: IdSchema,
  text: z.string().trim().min(1, "하고 싶은 말을 입력해 주세요.").max(1000, "1,000자까지 쓸 수 있어요."),
  tone: z.enum(["soft", "polite", "concise"]).default("soft"),
});

// 승인 후에만 보낸다: 본문에 confirm: true가 있어야 한다.
export const LetterSendBody = z.object({
  confirm: z.literal(true, { error: "보내기 전에 순화본을 확인했다는 승인(confirm: true)이 필요해요." }),
  softened: z.string().trim().min(1).max(1000).optional(), // 보낸 사람이 직접 고친 순화본
  riskAcknowledged: z.boolean().optional(), // 심각한 내용 안내를 보고 "그래도 다듬기"를 고른 경우
});

// 초안 고치기: 순화본 직접 고치기, 또는 (P5 편지 모드 카드) 받는 사람·익명 바꾸기. 하나 이상
export const LetterEditBody = z.object({
  softened: z.string().trim().min(1, "순화본이 비어 있어요.").max(1000, "1,000자까지 쓸 수 있어요.").optional(),
  recipient: z.discriminatedUnion("type", [
    z.object({ type: z.literal("member"), memberId: IdSchema }),
    z.object({ type: z.literal("team") }),
  ]).optional(),
  anonymous: z.boolean().optional(),
}).refine((b) => b.softened !== undefined || b.recipient !== undefined || b.anonymous !== undefined, { message: "바꿀 내용이 하나 이상 있어야 해요." });

export const LettersQuery = z.object({ teamId: IdSchema.optional() });

// 알림
// quietHours: {from,to} = 직접 정함, null = 알림 금지 시간 끄기, "default" = 기본값(23시~9시)으로 되돌리기
export const NotifySettingsBody = z
  .object({
    kakaoEnabled: z.boolean().optional(),
    quietHours: z.union([z.object({ from: Hour, to: Hour }), z.literal("default")]).nullable().optional(),
    participationRequests: z.boolean().optional(),
  })
  .refine((b) => b.kakaoEnabled !== undefined || b.quietHours !== undefined || b.participationRequests !== undefined, { message: "바꿀 설정이 하나 이상 있어야 해요." });

export const NoticeBody = z.object({
  kind: z.enum(["notice", "opinion_request"], { error: "kind는 notice 또는 opinion_request여야 해요." }),
  title: z.string().trim().min(1, "제목을 입력해 주세요.").max(80),
  body: z.string().trim().max(500).default(""),
});

// 에이전트
export const AgentChatBody = z.object({
  teamId: IdSchema,
  message: z.string().trim().min(1, "메시지를 입력해 주세요.").max(1000, "1,000자까지 보낼 수 있어요."),
});

// 리디자인 v2 P3: 항목 되돌리기, 확인 필요 답하기
export const RevertBody = z.object({ entity: z.enum(["topic", "topic_note", "task", "decision", "clarification"]), id: IdSchema });
export const AnswerBody = z.object({
  assigneeUserId: IdSchema.optional(),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  done: z.boolean().optional(),
  unknown: z.literal(true).optional(),
}).refine((a) => [a.assigneeUserId, a.due, a.done, a.unknown].filter((x) => x !== undefined).length === 1, { message: "답을 하나만 골라 주세요." });
// 리디자인 v2 P4: 팀 현황 — 바뀐 곳 강조 기준 시각, 항목 고치기·주제 합치기, 결정 바꾸기
export const BoardQuery = z.object({ since: z.iso.datetime({ offset: true, error: "기준 시각 형식이 올바르지 않아요." }).optional() });
const Title = (n: number) => z.string().trim().min(1, "내용을 입력해 주세요.").max(n, `${n}자까지 쓸 수 있어요.`);
export const EditItemBody = z.discriminatedUnion("entity", [
  z.object({ entity: z.literal("task"), id: IdSchema, set: z.object({
    title: Title(100).optional(),
    assigneeUserId: IdSchema.nullable().optional(),
    due: DateSchema.nullable().optional(),
    status: TaskStatusSchema.optional(),
    topicId: IdSchema.nullable().optional(),
    requirements: z.string().trim().max(2000, "수행 조건은 2,000자까지예요.").nullable().optional(),
  }).strict() }),
  z.object({ entity: z.literal("decision"), id: IdSchema, set: z.object({
    content: Title(300).optional(),
    kind: z.enum(["decided", "undecided"]).optional(),
    topicId: IdSchema.nullable().optional(),
  }).strict() }),
  z.object({ entity: z.literal("topic_note"), id: IdSchema, set: z.object({ content: Title(300).optional(), topicId: IdSchema.nullable().optional() }).strict() }),
  z.object({ entity: z.literal("topic"), id: IdSchema, set: z.object({ title: Title(80).optional(), mergeInto: IdSchema.optional() }).strict() }),
], { error: "고칠 항목(entity)은 task, decision, topic_note, topic 중 하나여야 해요." })
  .refine((b) => Object.keys(b.set).length === 1 || (b.entity === "task" && Object.keys(b.set).length >= 1), { message: "한 번에 하나만 고쳐 주세요(업무는 여러 칸을 함께 고칠 수 있어요).", path: ["set"] });
export const ChangeDecisionBody = z.object({ decisionId: IdSchema, content: Title(300) });
// 실제 데이터 정리 개선(A55~): 다시 정리할 업로드, 정리 실행 되돌리기
export const ReanalyzeBody = z.object({ uploadId: IdSchema });
export const RunRevertBody = z.object({ runId: IdSchema });

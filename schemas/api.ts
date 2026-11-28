// API 입력 검증 스키마 (3단계). ID 형식은 5단계에서 DB 키가 정해지면 좁힌다.
import { z } from "zod";

export const IdSchema = z
  .string({ error: "ID가 필요해요." })
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "ID 형식이 올바르지 않아요.");

const DateSchema = z.iso.date({ error: "날짜는 YYYY-MM-DD 형식이어야 해요." });
const Hour = z.number().int().min(0).max(23);

export const IdParams = z.object({ id: IdSchema });

// 인증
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

export const ConsentBody = z.object({
  consent: z.boolean({ error: "consent는 true 또는 false여야 해요." }),
});

// 업로드·분석
export const UPLOAD_EXTENSIONS = [".txt", ".md"] as const;

export const MappingBody = z.object({
  mappings: z
    .array(z.object({ chatName: z.string().min(1).max(100), memberId: IdSchema.nullable() }))
    .min(1, "연결할 이름이 하나 이상 있어야 해요.")
    .max(200),
});

export const ExtractionDecisionBody = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("approve") }),
  z.object({ decision: z.literal("reject") }),
  z.object({
    decision: z.literal("edit"),
    edited: z.record(z.string(), z.union([z.string().max(500), z.null()])),
  }),
], { error: "decision은 approve, reject, edit 중 하나여야 해요." });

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

export const ProposalDecisionBody = z.object({
  decision: z.enum(["approve", "reject"], { error: "decision은 approve 또는 reject여야 해요." }),
});

// 편지
export const LetterDraftBody = z.object({
  teamId: IdSchema,
  text: z.string().trim().min(1, "하고 싶은 말을 입력해 주세요.").max(1000, "1,000자까지 쓸 수 있어요."),
  recipient: z.discriminatedUnion("type", [
    z.object({ type: z.literal("member"), memberId: IdSchema }),
    z.object({ type: z.literal("team") }),
  ], { error: "받는 사람(recipient)은 팀원(member) 또는 팀 전체(team)여야 해요." }),
  anonymous: z.boolean().default(true), // 익명이 기본
});

// 승인 후에만 보낸다: 본문에 confirm: true가 있어야 한다.
export const LetterSendBody = z.object({
  confirm: z.literal(true, { error: "보내기 전에 순화본을 확인했다는 승인(confirm: true)이 필요해요." }),
  softened: z.string().trim().min(1).max(1000).optional(), // 보낸 사람이 직접 고친 순화본
});

export const LettersQuery = z.object({ teamId: IdSchema.optional() });

// 알림
export const NotifySettingsBody = z
  .object({
    kakaoEnabled: z.boolean().optional(),
    quietHours: z.object({ from: Hour, to: Hour }).nullable().optional(),
  })
  .refine((b) => b.kakaoEnabled !== undefined || b.quietHours !== undefined, { message: "바꿀 설정이 하나 이상 있어야 해요." });

// 에이전트
export const AgentChatBody = z.object({
  teamId: IdSchema,
  message: z.string().trim().min(1, "메시지를 입력해 주세요.").max(1000, "1,000자까지 보낼 수 있어요."),
});

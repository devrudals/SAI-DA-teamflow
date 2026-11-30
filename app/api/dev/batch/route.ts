import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handle, notFound, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { runNextBatch } from "@/lib/analysis/pipeline";
import type { ChatClient } from "@/lib/ai/structured";
import { uploadTeam } from "@/lib/uploads";
import { IdSchema } from "@/schemas/api";

// POST /api/dev/batch — 개발용(next dev에서만): 다음 묶음 하나를 '저장해 둔 예시 AI 응답'으로 정리한다(실제 AI 호출 없음).
// response가 문자열 "invalid"면 형식이 틀린 응답을 흉내 내 묶음 실패를 만든다(다시 시도 점검용).
// response가 "real"이면 실제 AI로 묶음 하나만 정리하고 부가 작업(참여 요청·의미 검색 임베딩)은 하지 않는다(실제 AI 시험 1회용).
const Body = z.object({ uploadId: IdSchema, response: z.union([z.record(z.string(), z.unknown()), z.literal("invalid"), z.literal("real")]) });
export const POST = handle(async (req: NextRequest) => {
  if (process.env.NODE_ENV !== "development") throw new ApiError(404, "찾을 수 없어요.");
  const user = await requireUser(req);
  const b = await parseJson(req, Body);
  const teamId = await uploadTeam(b.uploadId);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  if (b.response === "real") return ok(await runNextBatch(b.uploadId, { extras: false }));
  const text = b.response === "invalid" ? "{\"segments\": \"형식이 틀린 응답\"}" : JSON.stringify(b.response);
  const client = {
    chat: { completions: { create: async () => ({ choices: [{ message: { content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0 }, model: "fixture" }) } },
  } as unknown as ChatClient;
  return ok(await runNextBatch(b.uploadId, { client, extras: false }));
});

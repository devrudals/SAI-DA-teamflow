import type { NextRequest } from "next/server";
import { z } from "zod";
import type { ChatClient } from "@/lib/ai/structured";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { regroupTeam } from "@/lib/board/runs";
import { IdSchema } from "@/schemas/api";

// POST /api/dev/regroup — 개발용(next dev에서만): [주제 다시 묶기]를 '저장해 둔 예시 응답'으로(실제 AI 호출 없음, 점검 스크립트용)
const Body = z.object({ teamId: IdSchema, response: z.record(z.string(), z.unknown()) });
export const POST = handle(async (req: NextRequest) => {
  if (process.env.NODE_ENV !== "development") throw new ApiError(404, "찾을 수 없어요.");
  const user = await requireUser(req);
  const b = await parseJson(req, Body);
  const m = await requireTeamMember(user, b.teamId);
  const text = JSON.stringify(b.response);
  const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: text }, finish_reason: "stop" }], usage: { prompt_tokens: 0, completion_tokens: 0 }, model: "fixture" }) } } } as unknown as ChatClient;
  return ok(await regroupTeam(b.teamId, { id: user.id, role: m.role }, client));
});

import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { answerClarification } from "@/lib/board/clarify";
import { AnswerBody, IdParams } from "@/schemas/api";

// POST /api/clarifications/[id]/answer — 확인 필요 질문에 답하기(파일을 올린 사람·팀장·담당자). 팀원 확인은 안에서 한다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/clarifications/[id]/answer">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, AnswerBody);
  return ok(await answerClarification(id, user, body), "반영했어요.");
});

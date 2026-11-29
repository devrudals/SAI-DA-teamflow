import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { createDraft } from "@/lib/letters/service";
import { LetterDraftBody } from "@/schemas/api";

// POST /api/letters/draft — 털어놓은 원문을 암호화해 저장하고 AI로 순화 초안을 만든다. 초안만 만들고 보내지 않는다.
// AI가 실패하면 초안을 만들지 않고 실패 이유를 돌려준다(예시를 꾸며내지 않음).
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, LetterDraftBody);
  const draft = await createDraft(user, body);
  return ok(draft, draft.risk.flagged ? draft.risk.policy!.guidanceTitle : "사이다가 다듬어 봤어요. 확인한 뒤 보내 주세요.", 201);
});

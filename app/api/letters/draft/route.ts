import type { NextRequest } from "next/server";
import { ApiError, handle, notImplemented } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { LetterDraftBody } from "@/schemas/api";

// POST /api/letters/draft — 털어놓은 원문으로 순화 초안 만들기(9단계). 초안만 만들고 보내지 않는다.
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, LetterDraftBody);
  await requireTeamMember(user, body.teamId);
  if (body.recipient.type === "member" && body.recipient.memberId === user.id) {
    throw new ApiError(400, "자기 자신에게는 편지를 보낼 수 없어요.");
  }
  return notImplemented("편지 순화", "9단계");
});

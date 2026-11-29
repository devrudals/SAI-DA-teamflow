import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { sent } from "@/lib/letters/service";
import { LettersQuery } from "@/schemas/api";

// GET /api/letters/sent?teamId= — 내가 보낸·쓴 편지(원문은 보낸 사람 본인에게만, 읽음 정보 없음)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const { teamId } = parseQuery(req, LettersQuery);
  if (teamId) await requireTeamMember(user, teamId);
  const items = await sent(user, teamId);
  return ok({ items }, items.length ? "" : "보낸 편지가 없어요.");
});

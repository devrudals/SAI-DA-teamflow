import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseQuery } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { inbox } from "@/lib/letters/service";
import { LettersQuery } from "@/schemas/api";

// GET /api/letters/inbox?teamId= — 나에게 온 편지(승인된 순화본만, 익명이면 보낸 사람 정보 없음, 읽음 표시 없음)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const { teamId } = parseQuery(req, LettersQuery);
  if (teamId) await requireTeamMember(user, teamId);
  const items = await inbox(user, teamId);
  return ok({ items }, items.length ? "" : "받은 편지가 없어요.");
});

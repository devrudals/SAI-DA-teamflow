import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { CreateTeamBody } from "@/schemas/api";

// POST /api/teams — 팀 만들기. 만든 사람이 첫 팀장이 된다(5단계 저장).
export const POST = handle(async (req: NextRequest) => {
  await requireUser(req);
  await parseJson(req, CreateTeamBody);
  return notImplemented("팀 저장", "5단계");
});

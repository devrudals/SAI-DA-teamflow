import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { AgentChatBody } from "@/schemas/api";

// POST /api/agent/chat — 개인 전담 에이전트 '사이다'(11단계). 로그인한 사용자의 팀 데이터만 조회한다.
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, AgentChatBody);
  await requireTeamMember(user, body.teamId);
  return notImplemented("사이다 에이전트", "11단계");
});

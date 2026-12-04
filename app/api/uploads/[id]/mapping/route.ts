import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { linkChatNames, uploadTeam } from "@/lib/uploads";
import { IdParams, MappingBody } from "@/schemas/api";

// POST /api/uploads/[id]/mapping — 대화 속 이름 ↔ 팀원 연결. 사람이 고른 것만 저장한다.
// memberId: null은 "미연결"(연결을 풀고, 그 이름의 메시지는 어느 팀원에게도 붙이지 않음).
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/mapping">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  const { mappings } = await parseJson(req, MappingBody);
  const r = await linkChatNames(teamId, mappings, user.id);
  return ok(r, r.filled ? `이름 연결을 저장했어요. 그 이름이 맡은 일 ${r.filled}개의 담당자를 채웠어요.` : "이름 연결을 저장했어요.");
});

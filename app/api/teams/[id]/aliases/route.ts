import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { chatNamesForTeam, linkChatNames } from "@/lib/uploads";
import { IdParams, MappingBody } from "@/schemas/api";

// GET  /api/teams/[id]/aliases — 대화 속 이름과 연결 상태(이름별 메시지 수는 돌려주지 않음: 대화량을 보여 주지 않음)
// POST /api/teams/[id]/aliases — 대화 속 이름 ↔ 팀원 연결(사람이 고른 것만). 그 이름이 맡은 일의 담당자도 채운다.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/aliases">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  return ok({ items: (await chatNamesForTeam(id)).map((n) => ({ name: n.name, memberId: n.memberId })) });
});
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/aliases">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const { mappings } = await parseJson(req, MappingBody);
  const r = await linkChatNames(id, mappings, user.id);
  return ok({ items: r.chatNames.map((n) => ({ name: n.name, memberId: n.memberId })), filled: r.filled }, r.filled ? `연결했어요. 그 이름이 맡은 일 ${r.filled}개의 담당자를 채웠어요.` : "연결했어요.");
});

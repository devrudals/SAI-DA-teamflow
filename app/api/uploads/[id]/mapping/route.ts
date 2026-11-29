import type { NextRequest } from "next/server";
import { ApiError, handle, notFound, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { chatNamesForTeam, uploadTeam } from "@/lib/uploads";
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

  const names = mappings.map((m) => m.chatName);
  if (new Set(names).size !== names.length) throw new ApiError(400, "같은 이름이 두 번 들어 있어요.");
  const memberIds = [...new Set(mappings.map((m) => m.memberId).filter((x): x is string => !!x))];
  if (memberIds.length) {
    const found = await db()`SELECT user_id FROM team_members WHERE team_id = ${teamId} AND user_id = ANY(${memberIds})`;
    if (found.length !== memberIds.length) throw new ApiError(400, "이 팀의 구성원이 아닌 사람에게는 연결할 수 없어요.");
  }

  const sql = db();
  await sql.transaction(
    mappings.flatMap((m) => [
      // 먼저 이 이름을 모든 팀원의 별칭에서 빼고
      sql`UPDATE team_members SET aliases = array_remove(aliases, ${m.chatName}) WHERE team_id = ${teamId}`,
      // 고른 팀원이 있으면 그 사람에게만 붙인다
      ...(m.memberId
        ? [sql`UPDATE team_members SET aliases = array_append(aliases, ${m.chatName}) WHERE team_id = ${teamId} AND user_id = ${m.memberId}`]
        : []),
      sql`UPDATE chat_messages SET member_user_id = ${m.memberId} WHERE team_id = ${teamId} AND sender_name = ${m.chatName}`,
    ]),
  );
  return ok({ chatNames: await chatNamesForTeam(teamId) }, "이름 연결을 저장했어요.");
});

import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamLeader, requireTeamMember } from "@/lib/auth/team";
import { deleteTeam, teamCounts } from "@/lib/account/service";
import { db } from "@/lib/db";
import { DeleteTeamBody, IdParams } from "@/schemas/api";

// GET /api/teams/[id] — 팀 정보와 데이터 수(팀 구성원만). 팀 화면 요약·팀 삭제 전 안내에 쓴다.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const [t] = await db()`
    SELECT name, to_char(start_date, 'YYYY-MM-DD') AS start_date, to_char(end_date, 'YYYY-MM-DD') AS end_date,
           (SELECT max(created_at) FROM uploads WHERE team_id = ${id}) AS last_upload_at
    FROM teams WHERE id = ${id}`;
  return ok({ id, name: t.name, startDate: t.start_date ?? null, endDate: t.end_date ?? null, myRole: m.role, lastUploadAt: t.last_upload_at ?? null, counts: await teamCounts(id) });
});

// DELETE /api/teams/[id] — 팀 데이터 삭제(팀장만, 팀 이름을 똑같이 입력해야 함)
export const DELETE = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamLeader(user, id);
  const { confirmName } = await parseJson(req, DeleteTeamBody);
  const r = await deleteTeam(id, confirmName);
  return ok({ deleted: true }, `'${r.name}' 팀과 팀 데이터를 모두 지웠어요.`);
});

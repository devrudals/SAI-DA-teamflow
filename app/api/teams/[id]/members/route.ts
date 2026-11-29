import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamLeader, requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams, MemberRoleBody } from "@/schemas/api";

// GET /api/teams/[id]/members — 팀원 목록(닉네임, 역할, 분석 동의 여부, 연결된 대화 속 이름). 팀 구성원만.
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/members">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const rows = await db()`
    SELECT tm.user_id, u.nickname, tm.role, tm.consented_at, tm.aliases
    FROM team_members tm JOIN users u ON u.id = tm.user_id
    WHERE tm.team_id = ${id} ORDER BY tm.joined_at`;
  return ok({
    items: rows.map((r) => ({
      userId: r.user_id,
      nickname: r.nickname ?? null,
      role: r.role,
      consentedAt: r.consented_at ?? null,
      aliases: r.aliases,
      isMe: r.user_id === user.id,
    })),
  });
});

// PATCH /api/teams/[id]/members — 팀장이 다른 팀원을 팀장으로 지정(팀장은 여러 명 가능). 지금은 지정만 한다.
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/members">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamLeader(user, id);
  const b = await parseJson(req, MemberRoleBody);
  const rows = await db()`
    UPDATE team_members tm SET role = 'leader' FROM users u
    WHERE tm.team_id = ${id} AND tm.user_id = ${b.userId} AND u.id = tm.user_id RETURNING u.nickname`;
  if (!rows.length) throw new ApiError(404, "이 팀의 팀원이 아니에요.");
  return ok({ userId: b.userId, role: "leader" }, `${rows[0].nickname ?? "그 팀원"} 님을 팀장으로 지정했어요.`);
});

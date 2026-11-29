import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { IdParams, JoinTeamBody } from "@/schemas/api";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// POST /api/teams/[id]/join — 초대 코드로 팀 들어가기. 팀이 없거나 코드가 틀리면 같은 응답(팀 존재 여부를 알려 주지 않음).
// 들어온 사람은 팀원(member)이고, 대화 분석 동의는 각자 따로 한다(자동 동의 없음).
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/join">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const { inviteCode } = await parseJson(req, JoinTeamBody);
  const [t] = await db()`SELECT name, invite_code FROM teams WHERE id = ${id}`;
  if (!t?.invite_code || !same(t.invite_code as string, inviteCode)) throw new ApiError(403, "초대 링크가 올바르지 않거나 만료됐어요. 팀장에게 새 링크를 받아 주세요.");
  const inserted = await db()`
    INSERT INTO team_members (team_id, user_id, role) VALUES (${id}, ${user.id}, 'member')
    ON CONFLICT (team_id, user_id) DO NOTHING RETURNING user_id`;
  return ok({ id, name: t.name, joined: inserted.length > 0 }, inserted.length ? `'${t.name}' 팀에 들어왔어요.` : `이미 '${t.name}' 팀의 팀원이에요.`);
});

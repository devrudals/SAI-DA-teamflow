import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams, InviteBody } from "@/schemas/api";

// POST /api/teams/[id]/invite — 초대 링크 보기(팀 구성원 누구나). { rotate: true }면 팀장만 새 코드로 바꿀 수 있다(예전 링크는 더 못 씀).
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/invite">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const body = req.headers.get("content-type")?.includes("application/json") ? await parseJson(req, InviteBody) : undefined;
  if (body?.rotate && m.role !== "leader") throw new ApiError(403, "초대 링크는 팀장만 새로 만들 수 있어요.");
  const [t] = body?.rotate
    ? await db()`UPDATE teams SET invite_code = ${randomBytes(9).toString("base64url")} WHERE id = ${id} RETURNING invite_code`
    : await db()`UPDATE teams SET invite_code = COALESCE(invite_code, ${randomBytes(9).toString("base64url")}) WHERE id = ${id} RETURNING invite_code`;
  return ok({ inviteCode: t.invite_code as string, path: `/teams/new?team=${id}&code=${t.invite_code}` }, body?.rotate ? "새 초대 링크를 만들었어요. 예전 링크는 더 이상 쓸 수 없어요." : "");
});

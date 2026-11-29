import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamLeader, requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { IdParams, NoticeBody } from "@/schemas/api";

// GET /api/teams/[id]/notices — 팀 전체 공지·마감 리마인드·전체 의견 요청(팀 구성원 모두 봄)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/notices">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const rows = await db()`
    SELECT n.id, n.kind, n.title, n.body, n.created_at, n.notice_key, u.nickname AS author
    FROM notices n LEFT JOIN users u ON u.id = n.created_by
    WHERE n.team_id = ${id} ORDER BY n.created_at DESC LIMIT 100`;
  const items = rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, createdAt: r.created_at, author: r.author ?? (r.notice_key ? "사이다" : "탈퇴한 팀원") }));
  return ok({ items }, items.length ? "" : "아직 팀 공지가 없어요.");
});

// POST /api/teams/[id]/notices — 팀장이 팀 전체 공지·의견 요청을 올린다
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/notices">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamLeader(user, id);
  const b = await parseJson(req, NoticeBody);
  const [n] = await db()`
    INSERT INTO notices (team_id, kind, title, body, created_by) VALUES (${id}, ${b.kind}, ${b.title}, ${b.body}, ${user.id}) RETURNING id`;
  return ok({ id: n.id }, b.kind === "opinion_request" ? "팀 전체에 의견을 요청했어요." : "팀 공지를 올렸어요.", 201);
});

import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { CreateTeamBody } from "@/schemas/api";

// GET /api/teams — 내가 속한 팀 목록(내 역할, 분석 동의 현황)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const rows = await db()`
    SELECT t.id, t.name, to_char(t.start_date, 'YYYY-MM-DD') AS start_date, to_char(t.end_date, 'YYYY-MM-DD') AS end_date, me.role, me.consented_at IS NOT NULL AS i_consented,
           (SELECT count(*)::int FROM team_members x WHERE x.team_id = t.id) AS members,
           (SELECT count(consented_at)::int FROM team_members x WHERE x.team_id = t.id) AS consented
    FROM team_members me JOIN teams t ON t.id = me.team_id
    WHERE me.user_id = ${user.id}
    ORDER BY t.created_at DESC`;
  return ok({
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      startDate: r.start_date ?? null,
      endDate: r.end_date ?? null,
      role: r.role,
      iConsented: r.i_consented,
      consent: { members: r.members, consented: r.consented },
    })),
  });
});

// POST /api/teams — 팀 만들기. 만든 사람이 첫 팀장이 된다. 분석 동의는 각자 따로 한다(자동 동의 없음).
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, CreateTeamBody);
  const [team] = await db()`
    WITH t AS (
      INSERT INTO teams (name, start_date, end_date, invite_code, created_by)
      VALUES (${body.name}, ${body.startDate}, ${body.endDate}, ${randomBytes(9).toString("base64url")}, ${user.id})
      RETURNING id, name
    ), m AS (
      INSERT INTO team_members (team_id, user_id, role) SELECT id, ${user.id}, 'leader' FROM t
    )
    SELECT id, name FROM t`;
  return ok({ id: team.id, name: team.name }, "팀을 만들었어요.", 201);
});

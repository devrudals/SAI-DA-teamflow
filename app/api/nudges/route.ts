import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

// GET /api/nudges — 나에게 온 개인 참여 요청·리마인드(받는 사람 = 로그인 사용자인 것만. 다른 사람 것을 조회하는 경로는 없다)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const rows = await db()`
    SELECT n.id, n.kind, n.topic, n.body, n.link_path, n.created_at, n.scheduled_for, t.name AS team_name
    FROM nudges n JOIN teams t ON t.id = n.team_id
    WHERE n.recipient_user_id = ${user.id} AND (n.scheduled_for IS NULL OR n.scheduled_for <= now())
    ORDER BY n.created_at DESC LIMIT 100`;
  const items = rows.map((r) => ({ id: r.id, kind: r.kind, topic: r.topic, body: r.body, linkPath: r.link_path, teamName: r.team_name, createdAt: r.created_at }));
  return ok({ items }, items.length ? "" : "받은 요청이 없어요.");
});

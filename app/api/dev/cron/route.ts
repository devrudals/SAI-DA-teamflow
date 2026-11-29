import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { createParticipationNudges, runDailyReminders } from "@/lib/reminders/service";

// POST /api/dev/cron — 개발용: Cron을 수동 실행한다(next dev에서만). 내가 속한 팀만 대상으로 한다.
// 참여 요청도 다시 계산해 볼 수 있다(최근 24시간 안에 분석된 메시지 기준).
export const POST = handle(async (req: NextRequest) => {
  if (process.env.NODE_ENV !== "development") throw new ApiError(404, "찾을 수 없어요.");
  const user = await requireUser(req);
  const teams = (await db()`SELECT team_id FROM team_members WHERE user_id = ${user.id}`).map((r) => r.team_id as string);
  const daily = await runDailyReminders({ teamIds: teams });
  let participation = 0;
  for (const t of teams) participation += (await createParticipationNudges(t, new Date(Date.now() - 24 * 3600_000))).created;
  return ok({ daily, participationCreated: participation }, "개발용 Cron을 실행했어요(내 팀만).");
});

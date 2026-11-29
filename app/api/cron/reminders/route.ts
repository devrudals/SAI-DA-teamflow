import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { getCronSecret } from "@/lib/env";
import { runDailyReminders } from "@/lib/reminders/service";

// GET /api/cron/reminders — Vercel Cron이 하루 1번 부른다(vercel.json "0 0 * * *" = UTC 0시 = 한국 9시대, Hobby는 하루 1번·시 단위 정확도).
// Authorization: Bearer <CRON_SECRET>가 맞을 때만 실행. 같은 공지·요청은 키로 막아 겹쳐 실행돼도 안전하다.
function authorized(req: NextRequest): boolean {
  const secret = getCronSecret();
  if (!secret) throw new ApiError(503, "CRON_SECRET이 설정되지 않아 예약 작업을 실행할 수 없어요.");
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const GET = handle(async (req: NextRequest) => {
  if (!authorized(req)) throw new ApiError(401, "예약 작업 인증에 실패했어요.");
  const r = await runDailyReminders();
  return ok(r, `팀 공지 ${r.notices}개, 개인 마감 리마인드 ${r.deadlineNudges}개를 만들었어요.`);
});

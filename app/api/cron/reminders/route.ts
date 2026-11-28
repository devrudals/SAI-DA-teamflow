import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";

// GET /api/cron/reminders — Vercel Cron이 부른다. Authorization: Bearer <CRON_SECRET>가 맞을 때만 실행(10단계에서 리마인드 로직).
function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new ApiError(503, "CRON_SECRET이 설정되지 않아 예약 작업을 실행할 수 없어요.");
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export const GET = handle(async (req: NextRequest) => {
  if (!authorized(req)) throw new ApiError(401, "예약 작업 인증에 실패했어요.");
  return ok({ processed: 0, sent: 0, skipped: 0 }, "리마인드 로직은 10단계에서 연결돼요. 보낸 알림은 없어요.");
});

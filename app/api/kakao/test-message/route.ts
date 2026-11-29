import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { sendKakaoToMe } from "@/tools/sendKakaoToMe";

// POST /api/kakao/test-message — 로그인한 본인의 '나와의 채팅방'에 테스트 메시지 1통(개발·배포 후 확인용).
// 본인에게만 가고, 1분에 한 번으로 제한한다.
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const recent = await db()`
    SELECT 1 FROM notification_log
    WHERE user_id = ${user.id} AND kind = 'test' AND result = 'sent' AND sent_at > now() - interval '1 minute' LIMIT 1`;
  if (recent.length) throw new ApiError(429, "테스트 메시지는 1분에 한 번만 보낼 수 있어요.");
  const r = await sendKakaoToMe(user.id, {
    title: "테스트 메시지",
    body: "카카오톡 '나와의 채팅방' 알림이 잘 도착하는지 확인하는 메시지예요.",
    linkPath: "/settings",
    kind: "test",
  });
  return ok(r, r.message);
});

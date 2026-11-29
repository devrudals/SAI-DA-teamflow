import type { NextRequest } from "next/server";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getTokenState, TALK_MESSAGE_SCOPE } from "@/lib/kakao/tokens";
import { effectiveQuietHours } from "@/lib/reminders/rules";
import { NotifySettingsBody } from "@/schemas/api";

// POST /api/settings/notify — 카톡 「나에게 보내기」 알림 켜기/끄기, 알림 받지 않는 시간, 참여 요청 받기
// quietHours: {from,to} = 직접 정함 / null = 끄기 / "default" = 기본값(23시~9시)
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, NotifySettingsBody);
  const sql = db();
  if (body.participationRequests !== undefined) {
    await sql`UPDATE users SET participation_requests_enabled = ${body.participationRequests}, updated_at = now() WHERE id = ${user.id}`;
  }
  let quiet: { from: number; to: number } | null | undefined;
  if (body.kakaoEnabled !== undefined || body.quietHours !== undefined) {
    const t = await getTokenState(user.id);
    if (!t) throw new ApiError(409, "카카오 로그인 정보가 없어요. 다시 로그인해 주세요.");
    if (body.kakaoEnabled === true && !t.scopes.includes(TALK_MESSAGE_SCOPE)) {
      throw new ApiError(409, "카카오톡 메시지 전송에 먼저 동의해 주세요.", { needsConsent: true });
    }
    const enabled = body.kakaoEnabled ?? t.notifyEnabled;
    let qEnabled = t.quietHoursEnabled;
    let from = t.quietFromHour;
    let to = t.quietToHour;
    if (body.quietHours === null) qEnabled = false;
    else if (body.quietHours === "default") [qEnabled, from, to] = [true, null, null];
    else if (body.quietHours) [qEnabled, from, to] = [true, body.quietHours.from, body.quietHours.to];
    await sql`
      UPDATE kakao_tokens SET notify_enabled = ${enabled}, quiet_hours_enabled = ${qEnabled}, quiet_from_hour = ${from}, quiet_to_hour = ${to}, updated_at = now()
      WHERE user_id = ${user.id}`;
    quiet = effectiveQuietHours(qEnabled, from, to);
  }
  return ok({ quietHours: quiet, participationRequests: body.participationRequests }, "알림 설정을 저장했어요.");
});

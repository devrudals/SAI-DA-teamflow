import { NextResponse, type NextRequest } from "next/server";
import { fail, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { deleteAccount } from "@/lib/account/service";
import { DeleteMeBody } from "@/schemas/api";
import { clearSessionCookie, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getTokenState, TALK_MESSAGE_SCOPE } from "@/lib/kakao/tokens";
import { effectiveQuietHours } from "@/lib/reminders/rules";

// GET /api/me — 내 정보와 카카오 연결 상태(토큰 값은 내보내지 않음)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const rows = await db()`SELECT id, nickname, created_at, participation_requests_enabled FROM users WHERE id = ${user.id}`;
  if (!rows.length) {
    // 세션은 유효하지만 계정이 지워진 경우
    const res = fail(401, "로그인이 필요해요.") as NextResponse;
    clearSessionCookie(res);
    return res;
  }
  const t = await getTokenState(user.id);
  return ok({
    id: rows[0].id,
    nickname: rows[0].nickname ?? null,
    participationRequests: rows[0].participation_requests_enabled,
    kakao: t
      ? {
          connected: true,
          talkMessageConsented: t.scopes.includes(TALK_MESSAGE_SCOPE),
          notifyEnabled: t.notifyEnabled,
          quietHours: effectiveQuietHours(t.quietHoursEnabled, t.quietFromHour, t.quietToHour), // 비어 있으면 기본값 23~9시
          quietHoursIsDefault: t.quietHoursEnabled && t.quietFromHour === null,
          accessExpiresAt: t.accessExpiresAt,
          refreshExpiresAt: t.refreshExpiresAt,
        }
      : { connected: false },
  });
});

// DELETE /api/me — 탈퇴(내 데이터 삭제). 내가 유일한 팀장인 팀이 있으면 409. 무엇이 지워지는지는 GET /api/me/deletion으로 먼저 보여 준다.
export const DELETE = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  await parseJson(req, DeleteMeBody);
  const { unlink } = await deleteAccount(user.id);
  const res = ok(
    { unlink },
    unlink === "failed"
      ? "탈퇴했어요. 카카오 연결 끊기는 실패했어요. 카카오톡 > 설정 > 카카오계정 > 연결된 서비스 관리에서 사이:다를 직접 끊어 주세요."
      : "탈퇴했어요. 내 계정과 카카오 연결 정보를 지웠어요.",
  ) as NextResponse;
  clearSessionCookie(res);
  return res;
});

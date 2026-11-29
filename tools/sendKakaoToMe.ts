import "server-only";
import { db } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/env";
import { KakaoApiError, sendMemoText } from "@/lib/kakao/api";
import { buildText, inQuietHours } from "@/lib/kakao/message-text";
import { effectiveQuietHours } from "@/lib/reminders/rules";
import { getTokenState, getValidAccessToken, markTalkMessageRevoked, TALK_MESSAGE_SCOPE, TokenUnavailableError } from "@/lib/kakao/tokens";

// sendKakaoToMe: 그 사용자 자신의 카카오톡 '나와의 채팅방'으로만 보낸다(다른 사람에게 보내는 기능 없음).
// 보내는 조건: 카카오톡 메시지 전송 동의(talk_message) + 알림 켜짐 + 알림 금지 시간이 아님. 아니면 "skipped".
// 보낸 사람은 본인으로 표시되므로 내용 앞에 "[사이:다]"를 붙인다. 모든 결과는 notification_log에 남긴다.

export type SendInput = {
  title: string;
  body: string;
  linkPath: string; // 앱 내부 경로("/"로 시작). 링크 = APP_BASE_URL + linkPath
  kind?: string; // notification_log 종류(중복 방지용), 기본 "general"
  targetId?: string | null; // 같은 대상에 같은 종류 알림은 한 번만 "sent"
};

export type SkipReason = "no_token" | "no_consent" | "notify_off" | "quiet_hours" | "duplicate";
export type FailReason = "token_expired" | "token_refresh_failed" | "rate_limited" | "kakao_error" | "network";

export type SendResult =
  | { status: "sent"; message: string }
  | { status: "skipped"; reason: SkipReason; message: string }
  | { status: "failed"; reason: FailReason; message: string };

const MESSAGES: Record<SkipReason | FailReason, string> = {
  no_token: "카카오로 로그인한 기록이 없어 카톡으로 보내지 않았어요. 웹 편지함에서 확인할 수 있어요.",
  no_consent: "카카오톡 메시지 전송에 동의하지 않아 카톡으로 보내지 않았어요. 설정에서 동의할 수 있어요.",
  notify_off: "카톡 알림이 꺼져 있어 보내지 않았어요. 설정에서 켤 수 있어요.",
  quiet_hours: "알림 받지 않는 시간이라 카톡으로 보내지 않았어요.",
  duplicate: "같은 알림을 이미 보냈어요.",
  token_expired: "카카오 로그인이 만료됐어요. 다시 로그인해 주세요.",
  token_refresh_failed: "카카오 로그인 정보를 갱신하지 못했어요. 잠시 후 다시 시도해 주세요.",
  rate_limited: "카카오 메시지 발송 한도를 넘었어요. 잠시 후 다시 시도해 주세요.",
  kakao_error: "카카오톡 메시지를 보내지 못했어요. 잠시 후 다시 시도해 주세요.",
  network: "카카오 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
};

async function log(userId: string, kind: string, targetId: string | null, result: "sent" | "skipped" | "failed", errorCode: string | null) {
  try {
    await db()`
      INSERT INTO notification_log (user_id, channel, kind, target_id, result, error_code)
      VALUES (${userId}, 'kakao_memo', ${kind}, ${targetId}, ${result}, ${errorCode})`;
    return true;
  } catch (e) {
    // 같은 대상·종류의 'sent'가 이미 있으면(유니크 인덱스) 중복
    if ((e as { code?: string }).code === "23505") return false;
    throw e;
  }
}

export async function sendKakaoToMe(userId: string, input: SendInput): Promise<SendResult> {
  const kind = input.kind ?? "general";
  const targetId = input.targetId ?? null;
  const skip = async (reason: SkipReason): Promise<SendResult> => {
    await log(userId, kind, targetId, "skipped", reason);
    return { status: "skipped", reason, message: MESSAGES[reason] };
  };
  const fail = async (reason: FailReason, code: string | null): Promise<SendResult> => {
    await log(userId, kind, targetId, "failed", code ?? reason);
    return { status: "failed", reason, message: MESSAGES[reason] };
  };

  if (!input.linkPath.startsWith("/") || input.linkPath.startsWith("//")) throw new Error("linkPath는 앱 내부 경로여야 합니다.");

  const state = await getTokenState(userId);
  if (!state) return skip("no_token");
  if (!state.scopes.includes(TALK_MESSAGE_SCOPE)) return skip("no_consent");
  if (!state.notifyEnabled) return skip("notify_off");
  const quiet = effectiveQuietHours(state.quietHoursEnabled, state.quietFromHour, state.quietToHour);
  if (quiet && inQuietHours(quiet.from, quiet.to)) return skip("quiet_hours");
  if (targetId) {
    const dup = await db()`
      SELECT 1 FROM notification_log
      WHERE user_id = ${userId} AND channel = 'kakao_memo' AND kind = ${kind} AND target_id = ${targetId} AND result = 'sent' LIMIT 1`;
    if (dup.length) return { status: "skipped", reason: "duplicate", message: MESSAGES.duplicate };
  }

  const text = buildText(input.title, input.body);
  const url = getAppBaseUrl() + input.linkPath;

  // 토큰이 무효(-401)면 강제로 갱신해 한 번만 다시 시도한다(재시도 상한 1회).
  for (let attempt = 0; attempt < 2; attempt++) {
    let token: string;
    try {
      token = await getValidAccessToken(userId, { force: attempt > 0 });
    } catch (e) {
      if (e instanceof TokenUnavailableError) {
        if (e.reason === "no_token") return skip("no_token");
        return fail(e.reason === "refresh_expired" ? "token_expired" : "token_refresh_failed", e.reason);
      }
      throw e;
    }
    try {
      await sendMemoText(token, text, url);
      const logged = await log(userId, kind, targetId, "sent", null);
      if (!logged) return { status: "skipped", reason: "duplicate", message: MESSAGES.duplicate };
      return { status: "sent", message: "카카오톡 '나와의 채팅방'으로 보냈어요." };
    } catch (e) {
      if (!(e instanceof KakaoApiError)) throw e;
      if (e.code === -401 && attempt === 0) continue;
      if (e.code === -401) return fail("token_expired", "-401");
      if (e.code === -402) {
        await markTalkMessageRevoked(userId);
        return skip("no_consent");
      }
      if (e.code === -10) return fail("rate_limited", "-10");
      if (e.httpStatus === 0) return fail("network", "network");
      return fail("kakao_error", e.code !== null ? String(e.code) : `http_${e.httpStatus}`);
    }
  }
  return fail("kakao_error", "retry_exhausted");
}

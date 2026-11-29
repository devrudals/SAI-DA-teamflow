import "server-only";
import { decrypt, encrypt } from "@/lib/crypto/aes";
import { db } from "@/lib/db";
import { getTokenEncryptionKey } from "@/lib/env";
import { KakaoApiError, refreshAccessToken, type KakaoTokenResponse } from "./api";

// 카카오 토큰 저장·갱신. 토큰은 암호화해서만 저장하고(aad로 사용자·종류를 묶음), 화면·로그에 내보내지 않는다.

export const TALK_MESSAGE_SCOPE = "talk_message";
const REFRESH_MARGIN_SEC = 60; // 만료 1분 전부터 갱신

const aad = (userId: string, kind: "access" | "refresh") => `kakao:${userId}:${kind}`;
const expiresAt = (sec: number) => new Date(Date.now() + sec * 1000).toISOString();
const parseScopes = (scope?: string) => (scope ?? "").split(/[\s,]+/).filter(Boolean);

// 로그인·추가 동의 직후 토큰 저장. 알림 켜짐·알림 금지 시간 설정은 건드리지 않는다.
export async function saveLoginTokens(userId: string, t: KakaoTokenResponse) {
  if (!t.refresh_token || !t.refresh_token_expires_in) throw new KakaoApiError(200, null, null, null, "리프레시 토큰이 응답에 없음");
  const key = getTokenEncryptionKey();
  const access = encrypt(key, t.access_token, aad(userId, "access"));
  const refresh = encrypt(key, t.refresh_token, aad(userId, "refresh"));
  const scopes = parseScopes(t.scope);
  await db()`
    INSERT INTO kakao_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at, scopes)
    VALUES (${userId}, ${access}, ${refresh}, ${expiresAt(t.expires_in)}, ${expiresAt(t.refresh_token_expires_in)}, ${scopes})
    ON CONFLICT (user_id) DO UPDATE SET
      access_token_enc = EXCLUDED.access_token_enc,
      refresh_token_enc = EXCLUDED.refresh_token_enc,
      access_expires_at = EXCLUDED.access_expires_at,
      refresh_expires_at = EXCLUDED.refresh_expires_at,
      scopes = EXCLUDED.scopes,
      updated_at = now()`;
}

export type TokenState = {
  scopes: string[];
  notifyEnabled: boolean;
  quietHoursEnabled: boolean;
  quietFromHour: number | null;
  quietToHour: number | null;
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
};

export async function getTokenState(userId: string): Promise<TokenState | null> {
  const rows = await db()`
    SELECT scopes, notify_enabled, quiet_hours_enabled, quiet_from_hour, quiet_to_hour, access_expires_at, refresh_expires_at
    FROM kakao_tokens WHERE user_id = ${userId}`;
  if (!rows.length) return null;
  const r = rows[0];
  return {
    scopes: r.scopes as string[],
    notifyEnabled: r.notify_enabled as boolean,
    quietHoursEnabled: r.quiet_hours_enabled as boolean,
    quietFromHour: r.quiet_from_hour as number | null,
    quietToHour: r.quiet_to_hour as number | null,
    accessExpiresAt: new Date(r.access_expires_at as string).toISOString(),
    refreshExpiresAt: r.refresh_expires_at ? new Date(r.refresh_expires_at as string).toISOString() : null,
  };
}

export class TokenUnavailableError extends Error {
  constructor(readonly reason: "no_token" | "refresh_expired" | "refresh_failed") {
    super(reason);
  }
}

// 쓸 수 있는 액세스 토큰을 돌려준다. 만료가 가까우면(또는 force) 리프레시 토큰으로 갱신한다.
export async function getValidAccessToken(userId: string, { force = false } = {}): Promise<string> {
  const rows = await db()`
    SELECT access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at
    FROM kakao_tokens WHERE user_id = ${userId}`;
  if (!rows.length) throw new TokenUnavailableError("no_token");
  const r = rows[0];
  const key = getTokenEncryptionKey();
  const accessValid = new Date(r.access_expires_at as string).getTime() - Date.now() > REFRESH_MARGIN_SEC * 1000;
  if (accessValid && !force) return decrypt(key, r.access_token_enc as string, aad(userId, "access"));

  if (r.refresh_expires_at && new Date(r.refresh_expires_at as string).getTime() <= Date.now()) {
    throw new TokenUnavailableError("refresh_expired");
  }
  let t: KakaoTokenResponse;
  try {
    t = await refreshAccessToken(decrypt(key, r.refresh_token_enc as string, aad(userId, "refresh")));
  } catch (e) {
    if (e instanceof KakaoApiError && e.oauthError === "invalid_grant") throw new TokenUnavailableError("refresh_expired");
    throw new TokenUnavailableError("refresh_failed");
  }
  const access = encrypt(key, t.access_token, aad(userId, "access"));
  if (t.refresh_token && t.refresh_token_expires_in) {
    // 갱신 응답에 새 리프레시 토큰이 오면 교체한다(기존 것이 1개월 미만 남았을 때).
    const refresh = encrypt(key, t.refresh_token, aad(userId, "refresh"));
    await db()`
      UPDATE kakao_tokens SET access_token_enc = ${access}, access_expires_at = ${expiresAt(t.expires_in)},
        refresh_token_enc = ${refresh}, refresh_expires_at = ${expiresAt(t.refresh_token_expires_in)}, updated_at = now()
      WHERE user_id = ${userId}`;
  } else {
    await db()`
      UPDATE kakao_tokens SET access_token_enc = ${access}, access_expires_at = ${expiresAt(t.expires_in)}, updated_at = now()
      WHERE user_id = ${userId}`;
  }
  return t.access_token;
}

// 카카오가 메시지 권한이 없다고 답하면(-402) 동의가 철회된 것으로 보고 scope에서 뺀다.
export async function markTalkMessageRevoked(userId: string) {
  await db()`
    UPDATE kakao_tokens SET scopes = array_remove(scopes, ${TALK_MESSAGE_SCOPE}), updated_at = now()
    WHERE user_id = ${userId}`;
}

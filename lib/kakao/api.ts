import "server-only";
import { getKakaoConfig } from "@/lib/env";

// 카카오 REST API 호출 (공식 문서 확인: developers.kakao.com/docs/ko/kakaologin/rest-api, kakaotalk-message/rest-api)
// - 인가: GET kauth.kakao.com/oauth/authorize (client_id, redirect_uri, response_type=code, state, scope=쉼표 구분)
// - 토큰: POST kauth.kakao.com/oauth/token (x-www-form-urlencoded, client_secret 포함)
// - 갱신: grant_type=refresh_token. 새 refresh_token은 기존 것이 1개월 미만 남았을 때만 응답에 옴
// - 만료: REST API 액세스 토큰 6시간, 리프레시 토큰 2개월(문서 기준). 실제 저장은 응답의 expires_in 값으로 한다
// - 사용자 정보: GET kapi.kakao.com/v2/user/me → id, kakao_account.profile.nickname
// - 나에게 보내기: POST kapi.kakao.com/v2/api/talk/memo/default/send (template_object, 텍스트 최대 200자) → result_code 0
// 토큰 값은 오류 메시지·로그에 넣지 않는다.

const KAUTH = "https://kauth.kakao.com";
const KAPI = "https://kapi.kakao.com";
const TIMEOUT_MS = 10_000;

export class KakaoApiError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: number | null, // kapi 오류 코드(-401, -402 …)
    readonly oauthError: string | null, // kauth 오류(invalid_grant …)
    readonly koe: string | null, // kauth 상세 코드(KOE…)
    message: string,
  ) {
    super(message);
  }
}

export type KakaoTokenResponse = {
  token_type: string;
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope?: string;
};

async function call(url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    throw new KakaoApiError(0, null, null, null, timeout ? "카카오 응답 시간 초과" : "카카오 서버에 연결하지 못함");
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    throw new KakaoApiError(
      res.status,
      typeof body?.code === "number" ? body.code : null,
      typeof body?.error === "string" ? body.error : null,
      typeof body?.error_code === "string" ? body.error_code : null,
      typeof body?.msg === "string" ? body.msg : typeof body?.error_description === "string" ? body.error_description : `HTTP ${res.status}`,
    );
  }
  return body;
}

const form = (data: Record<string, string>) => ({
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
  body: new URLSearchParams(data),
});

export function authorizeUrl(state: string, scope?: string[]): string {
  const { restApiKey, redirectUri } = getKakaoConfig();
  const u = new URL(`${KAUTH}/oauth/authorize`);
  u.searchParams.set("client_id", restApiKey);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("state", state);
  if (scope?.length) u.searchParams.set("scope", scope.join(","));
  return u.toString();
}

export async function exchangeCode(code: string): Promise<KakaoTokenResponse> {
  const { restApiKey, clientSecret, redirectUri } = getKakaoConfig();
  return (await call(`${KAUTH}/oauth/token`, form({
    grant_type: "authorization_code",
    client_id: restApiKey,
    redirect_uri: redirectUri,
    code,
    client_secret: clientSecret,
  }))) as KakaoTokenResponse;
}

export async function refreshAccessToken(refreshToken: string): Promise<KakaoTokenResponse> {
  const { restApiKey, clientSecret } = getKakaoConfig();
  return (await call(`${KAUTH}/oauth/token`, form({
    grant_type: "refresh_token",
    client_id: restApiKey,
    refresh_token: refreshToken,
    client_secret: clientSecret,
  }))) as KakaoTokenResponse;
}

export async function getMe(accessToken: string): Promise<{ id: number; nickname: string | null }> {
  const body = (await call(`${KAPI}/v2/user/me`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  })) as { id?: number; kakao_account?: { profile?: { nickname?: string } } };
  if (typeof body.id !== "number") throw new KakaoApiError(200, null, null, null, "사용자 ID가 응답에 없음");
  return { id: body.id, nickname: body.kakao_account?.profile?.nickname ?? null };
}

// 카카오 연결 끊기(탈퇴 때). 끊으면 이 앱에 준 동의와 토큰이 카카오 쪽에서도 사라진다.
export async function unlinkUser(accessToken: string): Promise<void> {
  await call(`${KAPI}/v1/user/unlink`, { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
}

export async function sendMemoText(accessToken: string, text: string, url: string): Promise<void> {
  const template = { object_type: "text", text, link: { web_url: url, mobile_web_url: url } };
  const body = (await call(`${KAPI}/v2/api/talk/memo/default/send`, {
    ...form({ template_object: JSON.stringify(template) }),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    },
  })) as { result_code?: number };
  if (body.result_code !== 0) throw new KakaoApiError(200, null, null, null, "result_code가 0이 아님");
}

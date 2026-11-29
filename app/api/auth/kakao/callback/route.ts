import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/api/response";
import { setSessionCookie } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getAppBaseUrl } from "@/lib/env";
import { exchangeCode, getMe, KakaoApiError } from "@/lib/kakao/api";
import { consumeState } from "@/lib/kakao/oauth-state";
import { saveLoginTokens } from "@/lib/kakao/tokens";

// GET /api/auth/kakao/callback?code=&state= (또는 ?error=)
// 인가 코드 → 토큰 발급(client_secret 포함) → 사용자 정보 조회 → users·kakao_tokens 저장 → 세션 쿠키 → 앱으로 이동.
// 브라우저가 오는 경로라 결과는 JSON이 아니라 앱 화면으로 보내고, 실패 이유는 짧은 코드(?login=)로만 전한다.
export const GET = handle(async (req: NextRequest) => {
  const p = req.nextUrl.searchParams;
  const base = getAppBaseUrl();
  const res = NextResponse.redirect(new URL("/", base), 302);
  const go = (path: string) => {
    res.headers.set("Location", new URL(path, base).toString());
    return res;
  };

  const next = consumeState(req, res, p.get("state") ?? undefined);
  if (!next) return go("/?login=state"); // 위조됐거나 오래된 요청
  if (p.get("error")) return go(p.get("error") === "access_denied" ? "/?login=cancelled" : "/?login=failed");
  const code = p.get("code");
  if (!code || code.length > 512) return go("/?login=failed");

  try {
    const tokens = await exchangeCode(code);
    const me = await getMe(tokens.access_token);
    const rows = await db()`
      INSERT INTO users (kakao_id, nickname) VALUES (${me.id}, ${me.nickname})
      ON CONFLICT (kakao_id) DO UPDATE SET nickname = COALESCE(EXCLUDED.nickname, users.nickname), updated_at = now()
      RETURNING id`;
    const userId = rows[0].id as string;
    await saveLoginTokens(userId, tokens);
    setSessionCookie(res, userId);
    return go(next);
  } catch (e) {
    // 토큰·코드 값은 남기지 않고 오류 종류만 기록
    console.error("[kakao] 로그인 처리 실패:", e instanceof KakaoApiError ? `${e.httpStatus} ${e.code ?? e.oauthError ?? ""} ${e.koe ?? ""}` : e instanceof Error ? e.name : typeof e);
    return go("/?login=failed");
  }
});

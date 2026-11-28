import type { NextRequest } from "next/server";
import { fail, handle, notImplemented } from "@/lib/api/response";
import { parseQuery } from "@/lib/api/validate";
import { KakaoCallbackQuery } from "@/schemas/api";

// GET /api/auth/kakao/callback?code=&state= — 인가 코드 → 토큰 → 사용자 정보 → 세션(6단계)
export const GET = handle(async (req: NextRequest) => {
  const q = parseQuery(req, KakaoCallbackQuery);
  if (q.error) return fail(400, "카카오 로그인이 취소되었거나 동의하지 않았어요.");
  return notImplemented("카카오 로그인 처리", "6단계");
});

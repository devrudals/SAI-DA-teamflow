import type { NextResponse } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { clearSessionCookie } from "@/lib/auth/session";

// POST /api/auth/logout — 우리 서비스 세션만 지운다.
// 카카오 로그아웃 API는 부르지 않는다: 부르면 카카오 토큰이 만료돼 「나에게 보내기」 알림도 끊기기 때문.
// 카카오 연결까지 끊으려면 설정의 "내 데이터 삭제"를 쓴다(13단계).
export const POST = handle(async () => {
  const res = ok(null, "로그아웃했어요.") as NextResponse;
  clearSessionCookie(res);
  return res;
});

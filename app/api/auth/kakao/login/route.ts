import { NextResponse, type NextRequest } from "next/server";
import { handle } from "@/lib/api/response";
import { parseQuery } from "@/lib/api/validate";
import { authorizeUrl } from "@/lib/kakao/api";
import { issueState } from "@/lib/kakao/oauth-state";
import { KakaoLoginQuery } from "@/schemas/api";

// GET /api/auth/kakao/login?scope=talk_message&next=/settings
// 카카오 인가 페이지로 보낸다. scope가 있으면 그 동의항목만 추가로 동의를 요청한다(설정 화면의 "메시지 전송 동의하기").
export const GET = handle(async (req: NextRequest) => {
  const q = parseQuery(req, KakaoLoginQuery);
  const res = NextResponse.redirect("https://kauth.kakao.com", 302);
  const state = issueState(res, q.next ?? "/home");
  res.headers.set("Location", authorizeUrl(state, q.scope ? [q.scope] : undefined));
  return res;
});

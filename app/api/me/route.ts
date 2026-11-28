import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";

// GET /api/me — 로그인한 내 정보. 지금은 개발용 임시 사용자만 있다(source: "dev-stub").
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  return ok({ id: user.id, nickname: null, source: user.source }, "개발용 임시 사용자예요. 닉네임은 카카오 로그인 연결 후 채워져요.");
});

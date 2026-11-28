import { handle, ok } from "@/lib/api/response";

// POST /api/auth/logout — 6단계에서 세션 쿠키 삭제를 붙인다. 지금은 지울 세션이 없다.
export const POST = handle(async () => ok(null, "로그아웃했어요."));

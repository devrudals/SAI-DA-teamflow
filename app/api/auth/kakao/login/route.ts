import { connection } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";

// GET /api/auth/kakao/login — 카카오 인가 페이지로 보낸다(6단계).
export const GET = handle(async () => {
  await connection(); // 요청마다 실행(빌드 때 고정 응답으로 굳지 않게)
  return notImplemented("카카오 로그인", "6단계");
});

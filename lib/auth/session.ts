import "server-only";
import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/response";
import { IdSchema } from "@/schemas/api";

// 로그인 사용자 확인. 6단계에서 카카오 로그인 세션(httpOnly 쿠키) 검증으로 바꾼다.
//
// [개발용 임시 장치] 아직 로그인이 없어서, `next dev`(NODE_ENV=development)에서만
// `x-saida-dev-user` 헤더로 사용자를 흉내 낼 수 있다. 프로덕션 빌드(next start, Vercel)에서는 무시된다.
// 6단계에서 세션이 생기면 이 장치를 지운다.
export const DEV_USER_HEADER = "x-saida-dev-user";

export type SessionUser = { id: string; source: "dev-stub" };

export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  if (process.env.NODE_ENV === "development") {
    const id = IdSchema.safeParse(req.headers.get(DEV_USER_HEADER));
    if (id.success) return { id: id.data, source: "dev-stub" };
  }
  return null;
}

export async function requireUser(req: NextRequest): Promise<SessionUser> {
  const user = await getSessionUser(req);
  if (!user) throw new ApiError(401, "로그인이 필요해요.");
  return user;
}

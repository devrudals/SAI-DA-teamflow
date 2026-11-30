import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { ApiError } from "@/lib/api/response";
import { getAppBaseUrl, getSessionSecret } from "@/lib/env";
import { IdSchema } from "@/schemas/api";
import { createSessionToken, verifySessionToken } from "./session-token";

// 로그인 세션: 카카오 로그인 성공 후 서명한 httpOnly 쿠키. (3단계의 개발용 x-saida-dev-user 헤더는 6단계에서 지움)
export const SESSION_COOKIE = "saida_session";
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7일

export type SessionUser = { id: string };

const isHttps = () => getAppBaseUrl().startsWith("https://");

export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  const payload = verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value, getSessionSecret());
  if (!payload || !IdSchema.safeParse(payload.uid).success) return null;
  return { id: payload.uid };
}

// 상태를 바꾸는 요청(POST·PATCH 등)은 우리 앱 화면에서 온 것만 받는다(다른 사이트에서 보낸 요청 차단).
function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const app = new URL(getAppBaseUrl());
  // 개발(next dev)에서만: 같은 기기의 127.0.0.1(같은 포트)은 localhost와 같은 화면으로 본다(점검 때 localhost 로그인 쿠키를 건드리지 않으려고)
  const loopback = process.env.NODE_ENV === "development" && app.hostname === "localhost" && origin === `${app.protocol}//127.0.0.1:${app.port || "80"}`;
  if (origin && origin !== app.origin && !loopback) {
    throw new ApiError(403, "이 요청은 사이:다 화면에서만 보낼 수 있어요.");
  }
}

export async function requireUser(req: NextRequest): Promise<SessionUser> {
  assertSameOrigin(req);
  const user = await getSessionUser(req);
  if (!user) throw new ApiError(401, "로그인이 필요해요.");
  return user;
}

export function setSessionCookie(res: NextResponse, userId: string) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  res.cookies.set(SESSION_COOKIE, createSessionToken({ uid: userId, exp }, getSessionSecret()), {
    httpOnly: true,
    secure: isHttps(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, secure: isHttps(), sameSite: "lax", path: "/", maxAge: 0 });
}

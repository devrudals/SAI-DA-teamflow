import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { getAppBaseUrl } from "@/lib/env";

// 카카오 로그인 요청 위조 방지(state). 로그인 시작 때 무작위 값을 httpOnly 쿠키와 카카오 요청에 같이 넣고,
// 콜백에서 둘이 같은지 확인한다. 돌아갈 경로(next)도 같은 쿠키에 담는다(이미 검증된 앱 내부 경로만).
const COOKIE = "saida_oauth";
const PATH = "/api/auth/kakao";
const TTL_SEC = 10 * 60;

const secure = () => getAppBaseUrl().startsWith("https://");

export function issueState(res: NextResponse, next: string): string {
  const state = randomBytes(24).toString("base64url");
  res.cookies.set(COOKIE, `${state}|${next}`, { httpOnly: true, secure: secure(), sameSite: "lax", path: PATH, maxAge: TTL_SEC });
  return state;
}

// 맞으면 돌아갈 경로, 아니면 null. 한 번 쓰면 쿠키를 지운다.
export function consumeState(req: NextRequest, res: NextResponse, state: string | undefined): string | null {
  const raw = req.cookies.get(COOKIE)?.value;
  res.cookies.set(COOKIE, "", { httpOnly: true, secure: secure(), sameSite: "lax", path: PATH, maxAge: 0 });
  if (!raw || !state) return null;
  const [want, next] = raw.split("|");
  const a = Buffer.from(want ?? "");
  const b = Buffer.from(state);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/home";
}

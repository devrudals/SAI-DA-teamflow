// 세션 쿠키 값: <payload base64url>.<HMAC-SHA256 서명 base64url>. 서명 키는 SESSION_SECRET.
// 값에는 사용자 ID와 만료 시각만 들어간다(토큰·개인정보 없음). 외부 패키지·server-only 없이 쓴다.
import { createHmac, timingSafeEqual } from "node:crypto";

export type SessionPayload = { uid: string; exp: number }; // exp: 초 단위 Unix 시각

const sign = (data: string, secret: string) => createHmac("sha256", secret).update(data).digest("base64url");

export function createSessionToken(payload: SessionPayload, secret: string): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data, secret)}`;
}

export function verifySessionToken(token: string | undefined, secret: string, nowSec = Math.floor(Date.now() / 1000)): SessionPayload | null {
  if (!token || token.length > 1024) return null;
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const want = Buffer.from(sign(data, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<SessionPayload>;
    if (typeof p.uid !== "string" || typeof p.exp !== "number" || p.exp <= nowSec) return null;
    return { uid: p.uid, exp: p.exp };
  } catch {
    return null;
  }
}

// AES-256-GCM 암호화(카카오 토큰·편지 원문). 키는 TOKEN_ENCRYPTION_KEY(32바이트).
// 저장 형식: v1.<iv>.<tag>.<암호문> (각 base64url). aad(추가 인증 데이터)로 "어느 사용자의 어떤 값인지"를 묶어
// 다른 행에 복사된 암호문은 복호화되지 않게 한다. 외부 패키지·server-only 없이 쓴다(스크립트 테스트용).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

export function encrypt(key: Buffer, plaintext: string, aad: string): string {
  if (key.length !== 32) throw new Error("암호화 키는 32바이트여야 합니다.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decrypt(key: Buffer, payload: string, aad: string): string {
  const [v, iv, tag, ct] = payload.split(".");
  if (v !== VERSION || !iv || !tag || ct === undefined) throw new Error("암호문 형식이 올바르지 않습니다.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

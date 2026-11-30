import "server-only";
import { AI_PROVIDERS, ENV_VARS, type AiProvider } from "./env-schema";

// 서버 전용 환경변수 읽기. 값은 절대 로그·응답에 출력하지 않는다.
// 오류 메시지에는 변수 이름과 이유만 넣는다.

export type { AiProvider };

function readOptional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : undefined;
}

function readValid(name: string): string {
  const value = readOptional(name);
  if (!value) throw new Error(`환경변수 ${name}이(가) 설정되지 않았습니다. .env.local을 확인해 주세요.`);
  const reason = ENV_VARS.find((v) => v.name === name)?.format?.(value, process.env);
  if (reason) throw new Error(`환경변수 ${name} 형식이 올바르지 않습니다: ${reason}`);
  return value;
}

// AI_PROVIDER에 맞는 키만 필수. 다른 제공자의 키는 비어 있어도 된다.
export function getAiConfig(): { provider: AiProvider; model: string; apiKey: string } {
  const provider = readValid("AI_PROVIDER");
  if (!AI_PROVIDERS.includes(provider as AiProvider)) {
    throw new Error(`AI_PROVIDER는 ${AI_PROVIDERS.join(" | ")} 중 하나여야 합니다.`);
  }
  const p = provider as AiProvider;
  return {
    provider: p,
    model: readValid("AI_MODEL"),
    apiKey: readValid(p === "openai" ? "OPENAI_API_KEY" : "OPENROUTER_API_KEY"),
  };
}

export function getKakaoConfig() {
  return {
    restApiKey: readValid("KAKAO_REST_API_KEY"),
    clientSecret: readValid("KAKAO_CLIENT_SECRET"),
    redirectUri: readValid("KAKAO_REDIRECT_URI"),
  };
}

export const getDatabaseUrl = () => readValid("DATABASE_URL");
export const getAppBaseUrl = () => readValid("APP_BASE_URL");
export const getSessionSecret = () => readValid("SESSION_SECRET");
export const getCronSecret = () => readOptional("CRON_SECRET");
export const getDedupeKey = () => readValid("DEDUPE_HMAC_KEY");

// AES-256-GCM 키(32바이트)
export function getTokenEncryptionKey(): Buffer {
  return Buffer.from(readValid("TOKEN_ENCRYPTION_KEY"), "base64");
}

// 설정 여부만 true/false로 돌려준다(값은 돌려주지 않음).
export function isSet(name: string): boolean {
  return readOptional(name) !== undefined;
}

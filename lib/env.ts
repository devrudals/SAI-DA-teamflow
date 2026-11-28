import "server-only";

// 서버 전용 환경변수 읽기. 값은 절대 로그·응답에 출력하지 않는다.

export type AiProvider = "openai" | "openrouter";

const AI_PROVIDERS: readonly AiProvider[] = ["openai", "openrouter"];

function readOptional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : undefined;
}

function readRequired(name: string): string {
  const value = readOptional(name);
  if (!value) {
    throw new Error(`환경변수 ${name}이(가) 설정되지 않았습니다. .env.local을 확인해 주세요.`);
  }
  return value;
}

export function getAiConfig(): { provider: AiProvider; model: string; apiKey: string } {
  const provider = readRequired("AI_PROVIDER");
  if (!AI_PROVIDERS.includes(provider as AiProvider)) {
    throw new Error(`AI_PROVIDER는 ${AI_PROVIDERS.join(" | ")} 중 하나여야 합니다.`);
  }
  const p = provider as AiProvider;
  return {
    provider: p,
    model: readRequired("AI_MODEL"),
    apiKey: readRequired(p === "openai" ? "OPENAI_API_KEY" : "OPENROUTER_API_KEY"),
  };
}

// 설정 여부만 true/false로 돌려준다(값은 돌려주지 않음).
export function isSet(name: string): boolean {
  return readOptional(name) !== undefined;
}

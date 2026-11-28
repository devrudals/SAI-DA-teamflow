import "server-only";
import OpenAI from "openai";
import { getAiConfig } from "@/lib/env";

// AI_PROVIDER에 맞는 OpenAI 호환 클라이언트를 만든다. 모델명은 AI_MODEL 환경변수에서만 읽는다.
// 실제 호출은 8단계 이후에 붙인다.

const BASE_URLS = {
  openai: undefined,
  openrouter: "https://openrouter.ai/api/v1",
} as const;

export function getAiClient(): { client: OpenAI; model: string } {
  const { provider, model, apiKey } = getAiConfig();
  return {
    client: new OpenAI({ apiKey, baseURL: BASE_URLS[provider] }),
    model,
  };
}

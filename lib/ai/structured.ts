// 구조화된 JSON 응답 받기(OpenAI 호환 chat.completions). 외부 패키지 타입에 묶이지 않게 client를 주입받는다(테스트용).
// 재시도 규칙(사용자 지정): 응답이 비었거나 JSON이 아니거나 스키마가 맞지 않으면 1번만 다시 시도한다. 429는 다시 시도하지 않는다.
import type { z } from "zod";

export type ChatClient = {
  chat: { completions: { create: (body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => Promise<unknown> } };
};

export type AttemptLog = { attempt: number; ok: boolean; reason?: string; model?: string; finishReason?: string; promptTokens?: number; completionTokens?: number; ms: number };

// (Node 타입 제거 실행을 위해 생성자 매개변수 속성 문법은 쓰지 않는다)
export class StructuredError extends Error {
  readonly code: "rate_limited" | "empty" | "length" | "invalid_json" | "schema_mismatch" | "unusable" | "api_error" | "timeout";
  readonly attempts: AttemptLog[];
  constructor(code: StructuredError["code"], message: string, attempts: AttemptLog[]) {
    super(message);
    this.code = code;
    this.attempts = attempts;
  }
}

const REASON: Record<StructuredError["code"], string> = {
  rate_limited: "AI 호출 한도를 넘었어요(429). 잠시 후 다시 시도해 주세요.",
  empty: "AI가 빈 응답을 보냈어요.",
  length: "AI가 답을 다 쓰기 전에 출력 한도에 닿았어요(생각하는 데 토큰을 다 썼을 수 있어요).",
  invalid_json: "AI 응답이 JSON 형식이 아니었어요.",
  schema_mismatch: "AI 응답이 정해진 형식과 맞지 않았어요.",
  unusable: "AI 응답 내용을 쓸 수 없었어요(너무 짧거나 비어 있음).",
  api_error: "AI 서버 오류가 났어요.",
  timeout: "AI 응답 시간이 초과됐어요.",
};

type Resp = { choices?: { finish_reason?: string; message?: { content?: string | null } }[]; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };

function stripFence(s: string): string {
  const t = s.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return m ? m[1] : t;
}

export async function callStructured<S extends z.ZodType>(opts: {
  client: ChatClient;
  model: string;
  system: string;
  user: string;
  schema: S;
  jsonSchema: Record<string, unknown>;
  schemaName: string;
  maxTokens: number;
  timeoutMs?: number;
  openrouter?: boolean; // OpenRouter면 JSON 형식을 지원하는 모델로만 보내 달라고 요청
  // 형식은 맞지만 내용이 쓸 수 없는 응답(예: 순화본이 한두 단어)을 거르는 추가 점검. 이유를 돌려주면 형식 오류처럼 1번 재시도한다.
  validate?: (data: z.infer<S>) => string | null;
}): Promise<{ data: z.infer<S>; attempts: AttemptLog[] }> {
  const attempts: AttemptLog[] = [];
  let lastCode: StructuredError["code"] = "api_error";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    let resp: Resp;
    try {
      resp = (await opts.client.chat.completions.create(
        {
          model: opts.model,
          messages: [
            { role: "system", content: opts.system },
            { role: "user", content: opts.user },
          ],
          temperature: 0,
          max_tokens: opts.maxTokens,
          response_format: { type: "json_schema", json_schema: { name: opts.schemaName, strict: false, schema: opts.jsonSchema } },
          // OpenRouter: JSON 형식을 지원하는 모델로만 보내고, 생각(reasoning)은 짧게·응답에서 빼게 한다.
          // (공식 문서: reasoning 토큰도 max_tokens 안에서 쓰여, 길게 생각하면 답이 비어 버릴 수 있음)
          ...(opts.openrouter ? { provider: { require_parameters: true }, reasoning: { effort: "low", exclude: true } } : {}),
        },
        { signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) },
      )) as Resp;
    } catch (e) {
      const status = (e as { status?: number }).status;
      const name = (e as { name?: string }).name;
      const code: StructuredError["code"] = status === 429 ? "rate_limited" : name === "TimeoutError" || name === "APIConnectionTimeoutError" ? "timeout" : "api_error";
      attempts.push({ attempt, ok: false, reason: `${code}${status ? ` (HTTP ${status})` : ""}`, ms: Date.now() - started });
      // 429는 다시 시도하지 않는다. 서버 오류·시간 초과도 무료 한도를 아끼려고 다시 시도하지 않는다.
      throw new StructuredError(code, REASON[code], attempts);
    }
    const log: AttemptLog = {
      attempt,
      ok: false,
      model: resp.model,
      promptTokens: resp.usage?.prompt_tokens,
      completionTokens: resp.usage?.completion_tokens,
      finishReason: resp.choices?.[0]?.finish_reason,
      ms: Date.now() - started,
    };
    const content = resp.choices?.[0]?.message?.content;
    if (!content || !content.trim()) {
      lastCode = log.finishReason === "length" ? "length" : "empty";
      attempts.push({ ...log, reason: lastCode });
      continue;
    }
    let json: unknown;
    try {
      json = JSON.parse(stripFence(content));
    } catch {
      lastCode = log.finishReason === "length" ? "length" : "invalid_json";
      attempts.push({ ...log, reason: lastCode });
      continue;
    }
    const parsed = opts.schema.safeParse(json);
    if (!parsed.success) {
      lastCode = "schema_mismatch";
      const where = parsed.error.issues.slice(0, 3).map((i) => i.path.join(".") || "(전체)").join(", ");
      attempts.push({ ...log, reason: `schema_mismatch: ${where}` });
      continue;
    }
    const bad = opts.validate?.(parsed.data);
    if (bad) {
      lastCode = "unusable";
      attempts.push({ ...log, reason: `unusable: ${bad}` });
      continue;
    }
    attempts.push({ ...log, ok: true });
    return { data: parsed.data, attempts };
  }
  throw new StructuredError(lastCode, `${REASON[lastCode]} 한 번 다시 시도했지만 같은 문제가 있었어요.`, attempts);
}

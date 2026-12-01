// Tool Calling 에이전트 루프(OpenAI 호환 chat.completions, 직접 구현). 외부 패키지·server-only 없음(테스트용으로 분리).
// 상한(사용자 결정): 도구 호출 최대 6회, 실행 최대 30초. 상한에 닿으면 final_answer만 쓸 수 있게 한다.
import { z } from "zod";

// 답 글에서 내부 ID(UUID)를 뺀다. 근거는 화면이 따로 보여 준다(P7 실제 호출에서 "근거 메시지: <ID>"가 그대로 나온 것을 고침)
const UUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export function stripIds(answer: string): string {
  const out = answer.split("\n")
    .map((l) => l.replace(UUID_IN_TEXT, "").replace(/\(\s*[,·\s]*\)/g, "").replace(/\s+$/, ""))
    .filter((l) => !/^[\s\-•*]*(근거|출처|ID|메시지 ID|업무 ID)[^:：]*[:：][\s,·]*$/i.test(l))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out || answer.replace(UUID_IN_TEXT, "").trim();
}

export const AGENT_LIMITS = { maxToolCalls: 6, timeoutMs: 30_000, maxLlmCalls: 9, maxToolResultChars: 6000 };

export const AgentOutput = z.object({
  answer: z.string().trim().min(1).max(3000),
  citations: z.object({ messageIds: z.array(z.string()).max(30).default([]), taskIds: z.array(z.string()).max(30).default([]) }).default({ messageIds: [], taskIds: [] }),
  proposals: z.array(z.object({ type: z.enum(["task_change", "letter_draft", "reminder"]), id: z.string(), summary: z.string().max(200) })).max(10).default([]),
  needsConfirmation: z.boolean().default(false),
});
export type AgentOutput = z.infer<typeof AgentOutput>;

export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolLog = { name: string; ok: boolean; ms: number; error?: string };
export type ChatClient = { chat: { completions: { create: (body: Record<string, unknown>, opts?: { signal?: AbortSignal }) => Promise<unknown> } } };

export class AgentError extends Error {
  readonly code: "rate_limited" | "timeout" | "empty" | "api_error" | "bad_final" | "too_many_calls";
  readonly toolLog: ToolLog[];
  constructor(code: AgentError["code"], message: string, toolLog: ToolLog[]) {
    super(message);
    this.code = code;
    this.toolLog = toolLog;
  }
}

export const FINAL_TOOL: ToolDef = {
  name: "final_answer",
  description: "모든 확인을 마친 뒤 사용자에게 줄 최종 답. 반드시 이 도구로 끝내세요.",
  parameters: {
    type: "object",
    properties: {
      answer: { type: "string" },
      citations: { type: "object", properties: { messageIds: { type: "array", items: { type: "string" } }, taskIds: { type: "array", items: { type: "string" } } } },
      proposals: { type: "array", items: { type: "object", properties: { type: { type: "string", enum: ["task_change", "letter_draft", "reminder"] }, id: { type: "string" }, summary: { type: "string" } }, required: ["type", "id", "summary"] } },
      needsConfirmation: { type: "boolean" },
    },
    required: ["answer"],
  },
};

type Msg = Record<string, unknown>;
type Resp = { choices?: { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] };

// 도구 결과에 나온 UUID만 근거로 인정한다(LLM이 지어낸 ID 제거)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function collectIds(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === "string" && UUID.test(v)) out.add(v.toLowerCase());
  else if (Array.isArray(v)) v.forEach((x) => collectIds(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => collectIds(x, out));
  return out;
}

export function keepSeenCitations(o: AgentOutput, seen: Set<string>): { output: AgentOutput; removed: number } {
  const ok = (id: string) => seen.has(id.toLowerCase());
  const messageIds = o.citations.messageIds.filter(ok);
  const taskIds = o.citations.taskIds.filter(ok);
  const proposals = o.proposals.filter((p) => ok(p.id));
  const removed = o.citations.messageIds.length - messageIds.length + o.citations.taskIds.length - taskIds.length + o.proposals.length - proposals.length;
  return { output: { ...o, citations: { messageIds, taskIds }, proposals }, removed };
}

export async function runAgentLoop(opts: {
  client: ChatClient;
  model: string;
  system: string;
  user: string;
  tools: ToolDef[];
  execute: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  extraBody?: Record<string, unknown>;
  limits?: Partial<typeof AGENT_LIMITS>;
  now?: () => number;
}): Promise<{ output: AgentOutput; toolLog: ToolLog[]; llmCalls: number; seenIds: Set<string>; removedCitations: number; plainText: boolean }> {
  const L = { ...AGENT_LIMITS, ...opts.limits };
  const now = opts.now ?? Date.now;
  const deadline = now() + L.timeoutMs;
  const toolLog: ToolLog[] = [];
  const seen = new Set<string>();
  const messages: Msg[] = [
    { role: "system", content: opts.system },
    { role: "user", content: opts.user },
  ];
  const asTool = (t: ToolDef) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } });
  let toolCalls = 0;
  let llmCalls = 0;
  let emptyRetried = false;

  while (true) {
    const remaining = deadline - now();
    if (remaining <= 0) throw new AgentError("timeout", `실행 시간 상한(${L.timeoutMs / 1000}초)에 닿았어요.`, toolLog);
    if (llmCalls >= L.maxLlmCalls) throw new AgentError("too_many_calls", "AI가 답을 마무리하지 못했어요.", toolLog);
    const forceFinal = toolCalls >= L.maxToolCalls;
    let resp: Resp;
    try {
      llmCalls++;
      resp = (await opts.client.chat.completions.create(
        {
          model: opts.model,
          messages,
          tools: forceFinal ? [asTool(FINAL_TOOL)] : [...opts.tools, FINAL_TOOL].map(asTool),
          tool_choice: forceFinal ? { type: "function", function: { name: FINAL_TOOL.name } } : "auto",
          temperature: 0,
          max_tokens: 3000,
          ...opts.extraBody,
        },
        { signal: AbortSignal.timeout(remaining) },
      )) as Resp;
    } catch (e) {
      const status = (e as { status?: number }).status;
      const name = (e as { name?: string }).name;
      if (status === 429) throw new AgentError("rate_limited", "AI 호출 한도를 넘었어요(429). 잠시 후 다시 시도해 주세요.", toolLog);
      // 우리 상한(AbortSignal.timeout)으로 끊기면 SDK는 APIUserAbortError를 던진다(P7 실제 호출에서 '서버 오류'로 잘못 보고된 것을 고침)
      if (name === "TimeoutError" || name === "AbortError" || name === "APIConnectionTimeoutError" || name === "APIUserAbortError" || now() >= deadline) throw new AgentError("timeout", `실행 시간 상한(${L.timeoutMs / 1000}초)에 닿았어요.`, toolLog);
      throw new AgentError("api_error", `AI 서버 오류가 났어요${status ? `(HTTP ${status})` : ""}.`, toolLog);
    }
    const msg = resp.choices?.[0]?.message;
    const calls = msg?.tool_calls ?? [];
    if (!calls.length) {
      if (msg?.content?.trim()) {
        // 도구 없이 글로만 답한 경우: 근거 ID가 없으므로 확인 필요로 표시
        return { output: { answer: stripIds(msg.content.trim().slice(0, 3000)), citations: { messageIds: [], taskIds: [] }, proposals: [], needsConfirmation: true }, toolLog, llmCalls, seenIds: seen, removedCitations: 0, plainText: true };
      }
      if (emptyRetried) throw new AgentError("empty", "AI가 빈 응답을 보냈어요. 한 번 다시 시도했지만 같았어요.", toolLog);
      emptyRetried = true;
      continue;
    }
    messages.push({ role: "assistant", content: msg?.content ?? null, tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: c.function })) });
    for (const c of calls) {
      if (c.function.name === FINAL_TOOL.name) {
        let parsed: AgentOutput;
        try {
          parsed = AgentOutput.parse(JSON.parse(c.function.arguments || "{}"));
        } catch {
          throw new AgentError("bad_final", "AI의 최종 답 형식이 맞지 않았어요.", toolLog);
        }
        const k = keepSeenCitations(parsed, seen);
        return { output: { ...k.output, answer: stripIds(k.output.answer) }, toolLog, llmCalls, seenIds: seen, removedCitations: k.removed, plainText: false };
      }
      let content: unknown;
      if (toolCalls >= L.maxToolCalls) {
        content = { error: `도구 호출 상한(${L.maxToolCalls}회)에 닿았어요. 지금까지 결과로 final_answer를 쓰세요.` };
      } else {
        toolCalls++;
        const started = now();
        try {
          const args = JSON.parse(c.function.arguments || "{}") as Record<string, unknown>;
          content = await opts.execute(c.function.name, args);
          collectIds(content, seen);
          toolLog.push({ name: c.function.name, ok: true, ms: now() - started });
        } catch (e) {
          const err = e instanceof SyntaxError ? "인자 형식 오류" : (e as Error).message.slice(0, 120);
          content = { error: err };
          toolLog.push({ name: c.function.name, ok: false, ms: now() - started, error: err });
        }
      }
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(content).slice(0, L.maxToolResultChars) });
    }
  }
}

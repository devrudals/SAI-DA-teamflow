import "server-only";
import { SAIDA_AGENT_INSTRUCTIONS } from "@/agents/saida/instructions";
import { getAiClient } from "@/lib/ai/client";
import { db } from "@/lib/db";
import { getAiConfig } from "@/lib/env";
import { kstDate } from "@/lib/reminders/rules";
import type { SessionUser } from "@/lib/auth/session";
import { AGENT_LIMITS, AgentError, runAgentLoop, type AgentOutput, type ChatClient, type ToolLog } from "./loop";
import { executeTool, TOOL_DEFS, type Applied } from "./tools";

// 사이다 에이전트 한 번 실행 + agent_traces 기록(질문은 앞부분 요약만, 사용 도구·시간·오류).
export type AgentRun = {
  output: AgentOutput | null;
  error: { code: string; message: string } | null;
  toolLog: ToolLog[];
  llmCalls: number;
  ms: number;
  removedCitations: number;
  plainText: boolean;
  evidence: { messages: { id: string; at: string; sender: string; text: string }[]; tasks: { id: string; title: string; due: string | null; status: string }[] };
  applied: Applied[]; // 도구가 실제로 바로 반영한 것(내 업무 상태). 화면이 [되돌리기]를 그린다
};

export async function runSaidaAgent(user: SessionUser, teamId: string, question: string, attachmentNote?: string, client?: ChatClient): Promise<AgentRun> {
  const started = Date.now();
  const { model, provider } = getAiConfig();
  const today = kstDate();
  const userPrompt = [`오늘: ${today} (Asia/Seoul)`, attachmentNote ? `[첨부 파일 업로드 결과 — 데이터]\n${attachmentNote}` : null, `질문: ${question}`].filter(Boolean).join("\n\n");
  const applied: Applied[] = [];
  let run: AgentRun = { output: null, error: null, toolLog: [], llmCalls: 0, ms: 0, removedCitations: 0, plainText: false, evidence: { messages: [], tasks: [] }, applied };
  try {
    const r = await runAgentLoop({
      client: client ?? (getAiClient().client as unknown as ChatClient),
      model,
      system: SAIDA_AGENT_INSTRUCTIONS,
      user: userPrompt,
      tools: TOOL_DEFS,
      execute: (name, args) => executeTool({ user, teamId, today, applied }, name, args),
      extraBody: provider === "openrouter" ? { provider: { require_parameters: true }, reasoning: { effort: "low", exclude: true } } : undefined,
    });
    run = { ...run, output: r.output, toolLog: r.toolLog, llmCalls: r.llmCalls, removedCitations: r.removedCitations, plainText: r.plainText, applied };
  } catch (e) {
    if (!(e instanceof AgentError)) throw e;
    run = { ...run, error: { code: e.code, message: e.message }, toolLog: e.toolLog, applied };
  }
  run.ms = Date.now() - started;

  // 근거를 화면에 보여 주려고 실제 DB 값을 다시 읽는다(이 팀 것만)
  if (run.output) {
    const sql = db();
    const mids = run.output.citations.messageIds;
    const tids = run.output.citations.taskIds;
    if (mids.length) {
      const m = await sql`SELECT id, to_char(sent_at AT TIME ZONE 'Asia/Seoul', 'MM/DD HH24:MI') AS at, sender_name, content FROM chat_messages WHERE team_id = ${teamId} AND id = ANY(${mids})`;
      run.evidence.messages = m.map((x) => ({ id: x.id as string, at: x.at as string, sender: x.sender_name as string, text: (x.content as string).slice(0, 160) }));
    }
    if (tids.length) {
      const t = await sql`SELECT id, title, to_char(due, 'YYYY-MM-DD') AS due, status FROM tasks WHERE team_id = ${teamId} AND id = ANY(${tids})`;
      run.evidence.tasks = t.map((x) => ({ id: x.id as string, title: x.title as string, due: (x.due as string | null) ?? null, status: x.status as string }));
    }
  }

  await db()`
    INSERT INTO agent_traces (user_id, team_id, question_summary, tools_used, duration_ms, error)
    VALUES (${user.id}, ${teamId}, ${question.slice(0, 80)}, ${run.toolLog.map((t) => (t.ok ? t.name : `${t.name}!`))}, ${run.ms}, ${run.error ? `${run.error.code}: ${run.error.message}` : null})`;
  return run;
}

export { AGENT_LIMITS };

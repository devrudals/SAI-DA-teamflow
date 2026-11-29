import "server-only";
import { getAiClient } from "@/lib/ai/client";
import { callStructured, StructuredError, type AttemptLog, type ChatClient } from "@/lib/ai/structured";
import { ApiError } from "@/lib/api/response";
import { db } from "@/lib/db";
import { getAiConfig } from "@/lib/env";
import { analysisConsent } from "@/lib/uploads";
import { buildPrompt, ExtractionOutput, extractionJsonSchema, postProcess, SYSTEM_PROMPT, type Candidate, type Dropped, type MessageInfo } from "./extract";
import { claimMessages, releaseMessages } from "./claim";
import { packBatches, segmentMessages, type Msg } from "./segments";

// 업로드된 새 메시지 분석(고정 절차, Agent 아님). 결과는 모두 대기(pending) 후보로만 저장하고,
// 사람이 승인한 것만 tasks·decisions(대시보드)에 들어간다.

const MAX_MESSAGES_PER_RUN = 400;
const MAX_OUTPUT_TOKENS = 6000; // 생각(reasoning) 토큰도 여기서 쓰이므로 여유를 둔다

export type AnalysisResult = {
  analyzedMessages: number;
  segments: number;
  requests: number;
  deferredSegments: number;
  candidates: Record<string, number>;
  dropped: Dropped[];
  attempts: AttemptLog[];
  segmentLabels: string[]; // 진단용: LLM이 돌려준 묶음 이름만(내용 없음)
  error: { code: string; message: string } | null;
};

export async function runAnalysis(teamId: string, uploadId: string | null, client?: ChatClient): Promise<AnalysisResult> {
  const consent = await analysisConsent(teamId);
  if (!consent.allConsented) {
    throw new ApiError(409, `팀원 모두가 대화 분석에 동의해야 분석할 수 있어요. (${consent.consented}/${consent.total}명 동의)`);
  }
  const sql = db();
  // 동시에 두 번 분석해도 같은 메시지를 두 번 보내지 않도록 먼저 가져간다(가져간 행은 analyzed_at이 찍힘)
  const claimed = await claimMessages(sql as never, teamId, MAX_MESSAGES_PER_RUN);
  const rows = [...claimed].sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at)));
  const result: AnalysisResult = { analyzedMessages: 0, segments: 0, requests: 0, deferredSegments: 0, candidates: {}, dropped: [], attempts: [], segmentLabels: [], error: null };
  if (!rows.length) return result;

  const msgs: Msg[] = rows.map((r) => ({
    id: r.id as string,
    sentAt: new Date(r.sent_at as string).toISOString(),
    senderName: r.sender_name as string,
    content: r.content as string,
    isSystem: r.is_system as boolean,
  }));
  const info = new Map<string, MessageInfo>(msgs.map((m) => [m.id, { content: m.content, senderName: m.senderName, sentAt: toSeoul(m.sentAt) }]));
  // 시각을 Asia/Seoul로 바꿔 LLM에 준다(상대 날짜 계산 기준)
  const segs = segmentMessages(msgs.map((m) => ({ ...m, sentAt: toSeoul(m.sentAt) })));
  const { batches, deferred } = packBatches(segs);
  result.segments = segs.length;
  result.deferredSegments = deferred.length;

  // 시스템 메시지는 분석하지 않는다(가져갈 때 이미 analyzed_at이 찍혀 다시 오지 않음)
  const processed = new Set(msgs.filter((m) => m.isSystem).map((m) => m.id));

  const taskRows = await sql`
    SELECT t.id, t.title, to_char(t.due, 'YYYY-MM-DD') AS due, (SELECT tm.aliases[1] FROM team_members tm WHERE tm.team_id = t.team_id AND tm.user_id = t.assignee_user_id) AS alias,
           u.nickname
    FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
    WHERE t.team_id = ${teamId} AND t.status <> 'done' ORDER BY t.created_at DESC LIMIT 40`;
  const tasks = taskRows.map((r) => ({ id: r.id as string, title: r.title as string, assigneeName: (r.alias ?? r.nickname ?? null) as string | null, due: (r.due as string | null) ?? null }));
  const decisions = (await sql`SELECT content, kind FROM decisions WHERE team_id = ${teamId} ORDER BY created_at DESC LIMIT 30`).map((r) => ({ content: r.content as string, kind: r.kind as "decided" | "undecided" }));
  const aliasRows = await sql`SELECT user_id, unnest(aliases) AS alias FROM team_members WHERE team_id = ${teamId}`;
  const aliasToMember = new Map(aliasRows.map((r) => [r.alias as string, r.user_id as string]));

  const { model } = getAiConfig();
  const ai = client ?? (getAiClient().client as unknown as ChatClient);
  const openrouter = getAiConfig().provider === "openrouter";

  try {
  for (const batch of batches) {
    const prepared = buildPrompt(batch, tasks, decisions);
    let out: ExtractionOutput;
    try {
      result.requests++;
      const r = await callStructured({
        client: ai,
        model,
        system: SYSTEM_PROMPT,
        user: prepared.userPrompt,
        schema: ExtractionOutput,
        jsonSchema: extractionJsonSchema(),
        schemaName: "team_chat_extraction",
        maxTokens: MAX_OUTPUT_TOKENS,
        openrouter,
      });
      result.attempts.push(...r.attempts);
      out = r.data;
    } catch (e) {
      if (!(e instanceof StructuredError)) throw e;
      result.attempts.push(...e.attempts);
      result.error = { code: e.code, message: e.message };
      break; // 이 묶음과 남은 묶음은 분석 안 함(다음에 다시)
    }
    result.segmentLabels.push(...out.segments.map((x) => `${x.segmentId}(${x.topics.length + x.issues.length + x.decisions.length + x.undecided.length + x.tasks.length + x.changes.length})`));
    const { candidates, dropped } = postProcess(out, prepared, info, aliasToMember);
    result.dropped.push(...dropped);
    await saveCandidates(teamId, uploadId, candidates);
    for (const c of candidates) result.candidates[c.kind] = (result.candidates[c.kind] ?? 0) + 1;
    const ids = batch.flatMap((s) => s.messages.map((m) => m.id));
    ids.forEach((id) => processed.add(id));
    result.analyzedMessages += ids.length;
  }
  } finally {
    // AI가 실패했거나, 다음으로 미뤘거나, 예상 못 한 오류가 난 묶음의 메시지는 되돌려 다음 실행에서 다시 분석한다
    await releaseMessages(sql as never, teamId, msgs.map((m) => m.id).filter((id) => !processed.has(id)));
  }
  return result;
}

function toSeoul(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.toISOString().slice(0, 19)}+09:00`;
}

async function saveCandidates(teamId: string, uploadId: string | null, candidates: Candidate[]) {
  if (!candidates.length) return;
  const sql = db();
  const queries = candidates.map((c) => {
    if (c.kind === "change") {
      const ch = c.content.changes as Record<string, { from: unknown; to: unknown }>;
      const before = Object.fromEntries(Object.entries(ch).map(([k, v]) => [k, v.from]));
      return sql`
        INSERT INTO proposals (team_id, task_id, before, after, reason, evidence_message_ids)
        VALUES (${teamId}, ${c.content.taskId as string}, ${JSON.stringify(before)}, ${JSON.stringify(ch)}, ${String(c.content.reason ?? "")}, ${c.evidenceMessageIds})`;
    }
    return sql`
      INSERT INTO extractions (team_id, upload_id, kind, content, evidence_message_ids)
      VALUES (${teamId}, ${uploadId}, ${c.kind}, ${JSON.stringify(c.content)}, ${c.evidenceMessageIds})`;
  });
  await sql.transaction(queries);
}

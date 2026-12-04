import "server-only";
import { randomUUID } from "node:crypto";
import { getAiClient } from "@/lib/ai/client";
import { callStructured, StructuredError, type ChatClient } from "@/lib/ai/structured";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { getAiConfig } from "@/lib/env";
import { analysisConsent } from "@/lib/uploads";
import { insertLogs, type LogInput } from "@/lib/board/rows";
import { createParticipationNudges } from "@/lib/reminders/service";
import { indexTeamSegments } from "@/lib/rag";
import { buildPrompt, ExtractionOutput, extractionJsonSchema, postProcess, SYSTEM_PROMPT, type MessageInfo } from "./extract";
import { planApply, type MsgInfo, type Plan, type TaskState } from "./apply";
import type { CompareTask } from "./compare";
import { MAX_BATCH_CHARS, packBatches, segmentMessages, type Msg } from "./segments";

// 파일 건네기 → 분석 → 반영(설계 §5 + CLAUDE.md 3차 결정). 묶음별 요청 + 단계 조회:
//   planUpload: 이 업로드의 새 메시지를 대화 묶음으로 나눠 upload_batches에 적는다(주제 묶기 단계)
//   runNextBatch: 다음 묶음 하나를 AI로 정리하고, 형식 검증을 통과하면 주제·논의 흐름만 바로 반영하고
//                 새 업무·결정·미결정은 반영 대기 후보(extractions), 기존 업무 변경·완료는 제안(proposals)으로 둔다. 실패한 묶음은 이유와 함께 남긴다
//   retryFailed: 실패한 묶음만 다시 대기로
//   progressOf: 지금 단계·묶음 수·요약(주제 N개, 반영 대기 N개, 확인 필요 N개)

const MAX_OUTPUT_TOKENS = 6000;
const MAX_BATCHES = 40;

export type UploadSummary = { topics: number; pending: number; tasks: number; decisions: number; changes: number; checks: number };
export type Progress = {
  uploadId: string;
  stage: string;
  total: number;
  ok: number;
  failed: number;
  pending: number;
  failures: { seq: number; reason: string }[];
  summary: UploadSummary;
  reverted: boolean;
};

const toSeoul = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.toISOString().slice(0, 19)}+09:00`;
};

async function uploadRow(uploadId: string) {
  const [u] = await db()`SELECT id, team_id, uploaded_by, stage, created_at, reverted_at FROM uploads WHERE id = ${uploadId}`;
  if (!u) throw notFound("업로드");
  return u as { id: string; team_id: string; uploaded_by: string | null; stage: string; created_at: string; reverted_at: string | null };
}

export async function progressOf(uploadId: string): Promise<Progress> {
  const sql = db();
  const u = await uploadRow(uploadId);
  const [c] = await sql`
    SELECT count(*)::int AS total, count(*) FILTER (WHERE status = 'ok')::int AS ok, count(*) FILTER (WHERE status = 'failed')::int AS failed,
           count(*) FILTER (WHERE status IN ('pending', 'running'))::int AS pending
    FROM upload_batches WHERE upload_id = ${uploadId}`;
  const failures = await sql`SELECT seq, error_reason FROM upload_batches WHERE upload_id = ${uploadId} AND status = 'failed' ORDER BY seq`;
  // 반영 대기: 이 업로드에서 나온 후보(extractions.upload_id) + 이 업로드 메시지를 근거로 한 변경 제안(proposals에는 업로드 칸이 없어 근거로 찾음)
  const [s] = await sql`
    WITH src AS (SELECT coalesce(reanalysis_of, id) AS id FROM uploads WHERE id = ${uploadId})
    SELECT
      (SELECT count(DISTINCT topic_id) FROM topic_notes WHERE upload_id = ${uploadId} AND reverted_at IS NULL AND topic_id IS NOT NULL)::int AS topics,
      (SELECT count(*) FROM extractions WHERE upload_id = ${uploadId} AND status = 'pending' AND kind = 'task')::int AS tasks,
      (SELECT count(*) FROM extractions WHERE upload_id = ${uploadId} AND status = 'pending' AND kind IN ('decision', 'undecided', 'issue'))::int AS decisions,
      (SELECT count(*) FROM proposals p WHERE p.status = 'pending' AND p.created_at >= ${u.created_at}
         AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = ANY(p.evidence_message_ids) AND m.upload_id = (SELECT id FROM src)))::int AS changes,
      (SELECT count(*) FROM clarifications WHERE upload_id = ${uploadId} AND status = 'open')::int AS checks`;
  return {
    uploadId, stage: u.stage, total: c.total, ok: c.ok, failed: c.failed, pending: c.pending,
    failures: failures.map((f) => ({ seq: f.seq as number, reason: (f.error_reason as string) ?? "알 수 없는 오류" })),
    summary: { topics: s.topics, pending: s.tasks + s.decisions + s.changes, tasks: s.tasks, decisions: s.decisions, changes: s.changes, checks: s.checks },
    reverted: !!u.reverted_at,
  };
}

// 주제 묶기: 이 업로드에서 새로 들어온 메시지를 대화 묶음으로 나눠 적어 둔다(이미 나눴으면 그대로)
export async function planUpload(uploadId: string): Promise<Progress> {
  const sql = db();
  const u = await uploadRow(uploadId);
  if (u.reverted_at) throw new ApiError(409, "되돌린 파일이에요. 같은 내용을 다시 정리하지 않아요.");
  const consent = await analysisConsent(u.team_id);
  if (!consent.allConsented) throw new ApiError(409, `팀원 모두가 대화 분석에 동의해야 정리할 수 있어요. (${consent.consented}/${consent.total}명 동의)`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM upload_batches WHERE upload_id = ${uploadId}`;
  if (n > 0) return progressOf(uploadId);

  await sql`UPDATE uploads SET stage = 'grouping' WHERE id = ${uploadId}`;
  // 이 업로드가 처음 가져온 메시지 중 아직 분석하지 않은 것(같은 메시지를 두 번 보내지 않도록 바로 표시)
  // 다시 정리용 업로드(reanalysis_of)는 원래 업로드의 메시지를 다시 분석한다(A56)
  const [ra] = await sql`SELECT coalesce(reanalysis_of, id) AS src FROM uploads WHERE id = ${uploadId}`;
  const rows = await sql`
    UPDATE chat_messages SET analyzed_at = now()
    WHERE upload_id = ${ra.src as string} AND analyzed_at IS NULL
    RETURNING id, sent_at, sender_name, content, is_system`;
  const msgs: Msg[] = rows.map((r) => ({ id: r.id as string, sentAt: toSeoul(new Date(r.sent_at as string).toISOString()), senderName: r.sender_name as string, content: r.content as string, isSystem: r.is_system as boolean }));
  const { batches } = packBatches(segmentMessages(msgs), MAX_BATCH_CHARS, MAX_BATCHES);
  const lists = batches.map((b) => b.flatMap((s) => s.messages.map((m) => m.id))).filter((l) => l.length);
  if (lists.length) {
    await sql`
      INSERT INTO upload_batches (upload_id, team_id, seq, message_ids)
      SELECT ${uploadId}, ${u.team_id}, x.seq, string_to_array(x.ids, ',')::uuid[]
      FROM unnest(${lists.map((_, i) => i + 1)}::int[], ${lists.map((l) => l.join(","))}::text[]) AS x(seq, ids)`;
  }
  await sql`UPDATE uploads SET stage = ${lists.length ? "organizing" : "done"} WHERE id = ${uploadId}`;
  return progressOf(uploadId);
}

export async function retryFailed(uploadId: string): Promise<Progress> {
  const sql = db();
  await uploadRow(uploadId);
  await sql`UPDATE upload_batches SET status = 'pending', error_code = NULL, error_reason = NULL, finished_at = NULL WHERE upload_id = ${uploadId} AND status = 'failed'`;
  await sql`UPDATE uploads SET stage = 'organizing' WHERE id = ${uploadId} AND EXISTS (SELECT 1 FROM upload_batches WHERE upload_id = ${uploadId} AND status = 'pending')`;
  return progressOf(uploadId);
}

// 반영 계획 → 한 트랜잭션(팀마다 잠금을 걸어 동시에 두 묶음이 겹쳐 쓰지 않게)
function executePlan(plan: Plan, teamId: string, uploadId: string, batchId: string) {
  const sql = db();
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`];
  if (plan.topics.length) q.push(sql`
    INSERT INTO topics (id, team_id, title, origin, upload_id)
    SELECT i, ${teamId}, t, 'ai', ${uploadId} FROM unnest(${plan.topics.map((x) => x.id)}::uuid[], ${plan.topics.map((x) => x.title)}::text[]) AS x(i, t)`);
  if (plan.notes.length) q.push(sql`
    INSERT INTO topic_notes (id, team_id, topic_id, content, evidence_message_ids, origin, upload_id)
    SELECT i, ${teamId}, p, c, string_to_array(e, ',')::uuid[], 'ai', ${uploadId}
    FROM unnest(${plan.notes.map((x) => x.id)}::uuid[], ${plan.notes.map((x) => x.topicId)}::uuid[], ${plan.notes.map((x) => x.content)}::text[], ${plan.notes.map((x) => x.evidence.join(","))}::text[]) AS x(i, p, c, e)`);
  // 반영 대기 후보(사람이 승인해야 팀 현황에 나옴)
  if (plan.extractions.length) q.push(sql`
    INSERT INTO extractions (id, team_id, upload_id, kind, content, evidence_message_ids)
    SELECT i, ${teamId}, ${uploadId}, k, c::jsonb, string_to_array(e, ',')::uuid[]
    FROM unnest(${plan.extractions.map((x) => x.id)}::uuid[], ${plan.extractions.map((x) => x.kind)}::text[], ${plan.extractions.map((x) => JSON.stringify(x.content))}::text[],
                ${plan.extractions.map((x) => x.evidence.join(","))}::text[]) AS x(i, k, c, e)`);
  // 기존 업무 변경·완료 제안
  if (plan.proposals.length) q.push(sql`
    INSERT INTO proposals (id, team_id, task_id, before, after, reason, evidence_message_ids)
    SELECT i, ${teamId}, t, b::jsonb, a::jsonb, r, coalesce(string_to_array(nullif(e, ''), ',')::uuid[], '{}')
    FROM unnest(${plan.proposals.map((x) => x.id)}::uuid[], ${plan.proposals.map((x) => x.taskId)}::uuid[], ${plan.proposals.map((x) => JSON.stringify(x.before))}::text[],
                ${plan.proposals.map((x) => JSON.stringify(x.after))}::text[], ${plan.proposals.map((x) => x.reason)}::text[], ${plan.proposals.map((x) => x.evidence.join(","))}::text[]) AS x(i, t, b, a, r, e)`);
  if (plan.clarifications.length) q.push(sql`
    INSERT INTO clarifications (id, team_id, upload_id, task_id, field, reason, ask_in_chat, options)
    SELECT i, ${teamId}, ${uploadId}, t, f, r, a, o::jsonb
    FROM unnest(${plan.clarifications.map((x) => x.id)}::uuid[], ${plan.clarifications.map((x) => x.taskId)}::uuid[], ${plan.clarifications.map((x) => x.field)}::text[],
                ${plan.clarifications.map((x) => x.reason)}::text[], ${plan.clarifications.map((x) => x.askInChat)}::boolean[], ${plan.clarifications.map((x) => JSON.stringify(x.options))}::text[]) AS x(i, t, f, r, a, o)`);
  const logs: LogInput[] = plan.log.map((l) => ({ teamId, entity: l.entity, entityId: l.entityId, action: l.action, before: l.before, after: l.after, actor: null, uploadId }));
  const lq = insertLogs(sql, logs);
  if (lq) q.push(lq);
  q.push(sql`UPDATE upload_batches SET status = 'ok', finished_at = now(), error_code = NULL, error_reason = NULL WHERE id = ${batchId}`);
  return sql.transaction(q as never);
}

async function finishIfDone(uploadId: string, teamId: string, extras: boolean) {
  const sql = db();
  const [c] = await sql`
    SELECT count(*) FILTER (WHERE status IN ('pending', 'running'))::int AS pending, count(*) FILTER (WHERE status = 'ok')::int AS ok,
           count(*) FILTER (WHERE status = 'failed')::int AS failed
    FROM upload_batches WHERE upload_id = ${uploadId}`;
  if (c.pending > 0) return;
  const stage = c.failed === 0 ? "done" : c.ok > 0 ? "partial" : "failed";
  const [prev] = await sql`UPDATE uploads u SET stage = ${stage} FROM (SELECT stage AS old FROM uploads WHERE id = ${uploadId}) p WHERE u.id = ${uploadId} RETURNING p.old, u.created_at`;
  if (!extras || !prev || ["done", "partial"].includes(prev.old as string) || c.ok === 0) return;
  // 처음 끝났을 때 한 번: 참여 요청, 의미 검색 문서(실패해도 정리 결과에는 영향 없음)
  const since = new Date(prev.created_at as string);
  try { await createParticipationNudges(teamId, since); } catch { /* 다음 Cron에서 다시 */ }
  try { await indexTeamSegments(teamId, { since }); } catch { /* 키워드 검색은 그대로 됨 */ }
}

// 다음 묶음 하나 정리. 실패하면 그 묶음만 실패로 남기고 이유를 알려 준다
export async function runNextBatch(uploadId: string, opts: { client?: ChatClient; extras?: boolean } = {}): Promise<Progress & { ran: number | null }> {
  const sql = db();
  const u = await uploadRow(uploadId);
  if (u.reverted_at) throw new ApiError(409, "되돌린 파일이에요.");
  const teamId = u.team_id;
  const [b] = await sql`
    UPDATE upload_batches SET status = 'running', attempts = attempts + 1
    WHERE id = (SELECT id FROM upload_batches WHERE upload_id = ${uploadId} AND status = 'pending' ORDER BY seq LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, seq, message_ids`;
  if (!b) {
    await finishIfDone(uploadId, teamId, opts.extras ?? true);
    return { ...(await progressOf(uploadId)), ran: null };
  }
  const fail = async (code: string, reason: string) => {
    await sql`UPDATE upload_batches SET status = 'failed', error_code = ${code}, error_reason = ${reason.slice(0, 300)}, finished_at = now() WHERE id = ${b.id}`;
  };
  try {
    const rows = await sql`SELECT id, sent_at, sender_name, content, is_system, member_user_id FROM chat_messages WHERE id = ANY(${b.message_ids}::uuid[]) ORDER BY sent_at, id`;
    const msgs: Msg[] = rows.map((r) => ({ id: r.id as string, sentAt: toSeoul(new Date(r.sent_at as string).toISOString()), senderName: r.sender_name as string, content: r.content as string, isSystem: r.is_system as boolean }));
    const info = new Map<string, MessageInfo>(msgs.map((m) => [m.id, { content: m.content, senderName: m.senderName, sentAt: m.sentAt }]));
    const msgInfo = new Map<string, MsgInfo>(rows.map((r) => [r.id as string, { senderMemberId: (r.member_user_id as string | null) ?? null, content: r.content as string, sentAt: toSeoul(new Date(r.sent_at as string).toISOString()) }]));
    const segs = segmentMessages(msgs);

    const taskRows = await sql`
      SELECT t.id, t.title, to_char(t.due, 'YYYY-MM-DD') AS due, t.status, t.assignee_user_id, t.requirements, t.description,
             (SELECT tm.aliases[1] FROM team_members tm WHERE tm.team_id = t.team_id AND tm.user_id = t.assignee_user_id) AS alias, u.nickname
      FROM tasks t LEFT JOIN users u ON u.id = t.assignee_user_id
      WHERE t.team_id = ${teamId} AND t.reverted_at IS NULL ORDER BY (t.status = 'done'), t.created_at DESC LIMIT 80`;
    const open = taskRows.filter((r) => r.status !== "done").slice(0, 40);
    const tasks = open.map((r) => ({ id: r.id as string, title: r.title as string, assigneeName: (r.alias ?? r.nickname ?? null) as string | null, due: (r.due as string | null) ?? null }));
    const existingTasks = new Map<string, TaskState>(open.map((r) => [r.id as string, { id: r.id as string, title: r.title as string, assigneeUserId: (r.assignee_user_id as string | null) ?? null, due: (r.due as string | null) ?? null, status: r.status as string, requirements: (r.requirements as string | null) ?? null }]));
    // 새 업무 후보와 비교할 업무(끝난 업무도 포함 — 끝난 일을 새 업무로 다시 만들지 않게)
    const compareTasks: CompareTask[] = taskRows.map((r) => ({ id: r.id as string, title: r.title as string, description: (r.description as string | null) ?? null, requirements: (r.requirements as string | null) ?? null,
      assigneeId: (r.assignee_user_id as string | null) ?? null, assigneeName: (r.alias ?? r.nickname ?? null) as string | null, due: (r.due as string | null) ?? null, status: r.status as string }));
    const decisions = (await sql`SELECT id, content, kind FROM decisions WHERE team_id = ${teamId} AND reverted_at IS NULL ORDER BY created_at DESC LIMIT 30`)
      .map((r) => ({ id: r.id as string, content: r.content as string, kind: r.kind as "decided" | "undecided" }));
    const topics = (await sql`SELECT id, title FROM topics WHERE team_id = ${teamId} AND reverted_at IS NULL AND merged_into IS NULL ORDER BY created_at DESC LIMIT 30`)
      .map((r) => ({ id: r.id as string, title: r.title as string }));
    const aliasRows = await sql`SELECT user_id, unnest(aliases) AS alias FROM team_members WHERE team_id = ${teamId}`;
    const aliasToMember = new Map(aliasRows.map((r) => [r.alias as string, r.user_id as string]));
    const [{ asked }] = await sql`SELECT count(*)::int AS asked FROM clarifications WHERE upload_id = ${uploadId} AND ask_in_chat`;

    const prepared = buildPrompt(segs, tasks, decisions, topics);
    const { model } = getAiConfig();
    const ai = opts.client ?? (getAiClient().client as unknown as ChatClient);
    let out: ExtractionOutput;
    try {
      const r = await callStructured({
        client: ai, model, system: SYSTEM_PROMPT, user: prepared.userPrompt, schema: ExtractionOutput, jsonSchema: extractionJsonSchema(),
        schemaName: "team_chat_extraction", maxTokens: MAX_OUTPUT_TOKENS, openrouter: getAiConfig().provider === "openrouter",
      });
      out = r.data;
    } catch (e) {
      if (!(e instanceof StructuredError)) throw e;
      await fail(e.code, e.message);
      return { ...(await progressOf(uploadId)), ran: b.seq as number };
    }
    const { candidates } = postProcess(out, prepared, info, aliasToMember);
    const plan = planApply(candidates, { teamId, uploadId, messages: msgInfo, existingTasks, compareTasks, askedSoFar: asked, newId: randomUUID });
    await executePlan(plan, teamId, uploadId, b.id as string);
  } catch (e) {
    await fail("internal", e instanceof ApiError ? e.message : "정리한 내용을 저장하지 못했어요.");
    if (!(e instanceof ApiError)) console.error("runNextBatch", (e as Error).message);
  }
  await finishIfDone(uploadId, teamId, opts.extras ?? true);
  return { ...(await progressOf(uploadId)), ran: b.seq as number };
}

// 한 번에 끝까지(점검 스크립트·예전 analyze 주소용). 화면은 묶음별 요청을 쓴다
export async function runAll(uploadId: string, opts: { client?: ChatClient; extras?: boolean; maxBatches?: number } = {}): Promise<Progress> {
  await planUpload(uploadId);
  for (let i = 0; i < (opts.maxBatches ?? MAX_BATCHES); i++) {
    const p = await runNextBatch(uploadId, opts);
    if (p.ran === null) return p;
  }
  return progressOf(uploadId);
}

import "server-only";
import { getAiClient } from "@/lib/ai/client";
import { callStructured, StructuredError, type ChatClient } from "@/lib/ai/structured";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { getAiConfig } from "@/lib/env";
import { analysisConsent } from "@/lib/uploads";
import { buildRegroupPrompt, planRegroup, REGROUP_MAX_ITEMS, REGROUP_SYSTEM, RegroupOutput, regroupJsonSchema, type RegroupItem, type RegroupTopic } from "@/lib/analysis/regroup";
import { insertLogs, setRow, type Entity, type LogInput, type Row } from "./rows";
import { revertUpload } from "./revert";

// 정리 실행(ai_runs): [주제 다시 묶기]와 [이 대화 다시 정리하기]. 바꾼 것은 change_log.run_id로 묶여 한 번에 되돌린다.
// 되돌리기 규칙은 파일 되돌리기와 같다: 그 뒤에 사람·다른 정리가 건드린 항목은 건너뛰고 개수를 알린다.

type Actor = { id: string; role: "leader" | "member" };

// ── [주제 다시 묶기] ──
export async function regroupTeam(teamId: string, actor: Actor, client?: ChatClient) {
  const sql = db();
  const consent = await analysisConsent(teamId);
  if (!consent.allConsented) throw new ApiError(409, `팀원 모두가 대화 분석에 동의해야 다시 묶을 수 있어요. (${consent.consented}/${consent.total}명 동의)`);
  const [topics, notes, decisions, tasks] = await Promise.all([
    sql`SELECT id, title, origin, edited_by FROM topics WHERE team_id = ${teamId} AND reverted_at IS NULL AND merged_into IS NULL ORDER BY created_at`,
    sql`SELECT id, topic_id, content AS text, evidence_message_ids AS ev, created_at FROM topic_notes WHERE team_id = ${teamId} AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL`,
    sql`SELECT id, topic_id, content AS text, evidence_message_ids AS ev, created_at FROM decisions WHERE team_id = ${teamId} AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL`,
    sql`SELECT id, topic_id, title AS text, evidence_message_ids AS ev, created_at FROM tasks WHERE team_id = ${teamId} AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL`,
  ]);
  const live = new Set(topics.map((t) => t.id as string));
  const evIds = [...new Set([...notes, ...decisions, ...tasks].map((r) => (r.ev as string[])[0]).filter(Boolean))];
  const evRows = evIds.length ? await sql`SELECT id, content, sent_at FROM chat_messages WHERE team_id = ${teamId} AND id = ANY(${evIds}::uuid[])` : [];
  const ev = new Map(evRows.map((r) => [r.id as string, { text: r.content as string, at: new Date(r.sent_at as string).toISOString() }]));
  const item = (entity: RegroupItem["entity"]) => (r: Record<string, unknown>): RegroupItem => {
    const e = ev.get(((r.ev as string[]) ?? [])[0]);
    return { entity, id: r.id as string, text: String(r.text), evidence: e?.text ?? "", at: e?.at ?? new Date(r.created_at as string).toISOString(), topicId: live.has(r.topic_id as string) ? (r.topic_id as string) : null };
  };
  const items = [...notes.map(item("topic_note")), ...decisions.map(item("decision")), ...tasks.map(item("task"))].sort((a, b) => a.at.localeCompare(b.at)).slice(0, REGROUP_MAX_ITEMS);
  if (items.length < 2) throw new ApiError(409, "다시 묶을 AI 정리 항목이 2개보다 적어요.");
  const ts: RegroupTopic[] = topics.map((t) => ({ id: t.id as string, title: t.title as string, locked: t.origin !== "ai" || !!t.edited_by }));
  const prep = buildRegroupPrompt(items, ts);
  const { model, provider } = getAiConfig();
  let out: RegroupOutput;
  try {
    const r = await callStructured({ client: client ?? (getAiClient().client as unknown as ChatClient), model, system: REGROUP_SYSTEM, user: prep.user, schema: RegroupOutput, jsonSchema: regroupJsonSchema(), schemaName: "regroup_topics", maxTokens: 4000, openrouter: provider === "openrouter" });
    out = r.data;
  } catch (e) {
    if (e instanceof StructuredError) throw new ApiError(e.code === "rate_limited" ? 429 : 502, `사이다가 주제를 묶지 못했어요. ${e.message}`);
    throw e;
  }
  const plan = planRegroup(out, prep);
  const [{ id: runId }] = await sql`SELECT gen_random_uuid() AS id`;
  const logs: LogInput[] = [];
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`,
    sql`INSERT INTO ai_runs (id, team_id, kind, summary, created_by) VALUES (${runId}, ${teamId}, 'regroup', ${JSON.stringify(plan.summary)}, ${actor.id})`];
  const newIds = new Map<string, string>();
  for (const t of plan.newTopics) {
    const [{ id }] = await sql`SELECT gen_random_uuid() AS id`;
    newIds.set(t.key, id as string);
    q.push(sql`INSERT INTO topics (id, team_id, title, origin) VALUES (${id}, ${teamId}, ${t.title.slice(0, 80)}, 'ai')`);
    logs.push({ teamId, entity: "topic", entityId: id as string, action: "create", before: null, after: { title: t.title }, actor: null, uploadId: null, runId: runId as string });
  }
  const after = new Map<string, string | null>(items.map((i) => [i.id, i.topicId]));
  for (const m of plan.moves) {
    const to = "existing" in m.to ? m.to.existing : newIds.get(m.to.key)!;
    after.set(m.item.id, to);
    const s = setRow(sql, m.item.entity as Entity, m.item.id, { topic_id: to });
    if (s) q.push(s);
    logs.push({ teamId, entity: m.item.entity, entityId: m.item.id, action: "update", before: { topic_id: m.item.topicId }, after: { topic_id: to }, actor: null, uploadId: null, runId: runId as string });
  }
  // 비게 된 AI 주제(사람이 만들거나 고치지 않은 것)는 숨긴다(되돌리면 다시 보임)
  const humanHeld = new Set((await sql`
    SELECT topic_id FROM (SELECT topic_id FROM topic_notes WHERE team_id = ${teamId} AND reverted_at IS NULL AND edited_by IS NOT NULL
      UNION SELECT topic_id FROM decisions WHERE team_id = ${teamId} AND reverted_at IS NULL AND (edited_by IS NOT NULL OR origin <> 'ai')
      UNION SELECT topic_id FROM tasks WHERE team_id = ${teamId} AND reverted_at IS NULL AND (edited_by IS NOT NULL OR origin <> 'ai')) x WHERE topic_id IS NOT NULL`).map((r) => r.topic_id as string));
  const stillUsed = new Set([...after.values()].filter(Boolean) as string[]);
  const now = new Date().toISOString();
  for (const t of ts) {
    if (t.locked || stillUsed.has(t.id) || humanHeld.has(t.id)) continue;
    const s = setRow(sql, "topic", t.id, { reverted_at: now });
    if (s) q.push(s);
    logs.push({ teamId, entity: "topic", entityId: t.id, action: "update", before: { reverted_at: null }, after: { reverted_at: now }, actor: null, uploadId: null, runId: runId as string });
  }
  const lq = insertLogs(sql, logs);
  if (lq) q.push(lq);
  await sql.transaction(q as never);
  return { runId: runId as string, ...plan.summary, unassigned: plan.unassigned, renamed: plan.newTopics.filter((t) => t.renamed).length };
}

// ── [이 대화 다시 정리하기](A56): 예전 방식으로 들어왔거나 다시 정리하고 싶은 업로드의 메시지를 다시 분석 ──
// 그 업로드가 만든 AI 정리(사람이 고치지 않은 것)는 숨기고, 원래 메시지의 분석 표시를 풀고, 정리용 새 업로드를 만든다(파일은 다시 받지 않음).
// P8: 사람이 승인해 반영한 업무·결정은 숨기지 않는다. 아직 대기 중인 그 업로드의 후보·제안은 닫고(새 정리에서 다시 나옴), 실행을 되돌리면 다시 연다.
export async function reanalyzeUpload(teamId: string, uploadId: string, actor: Actor) {
  const sql = db();
  const [u] = await sql`SELECT id, team_id, format, total_lines, new_messages, duplicates, parse_failures, masked_count, reverted_at, coalesce(reanalysis_of, id) AS src FROM uploads WHERE id = ${uploadId}`;
  if (!u || u.team_id !== teamId) throw notFound("업로드");
  const src = u.src as string;
  const consent = await analysisConsent(teamId);
  if (!consent.allConsented) throw new ApiError(409, `팀원 모두가 대화 분석에 동의해야 다시 정리할 수 있어요. (${consent.consented}/${consent.total}명 동의)`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM chat_messages WHERE upload_id = ${src} AND NOT is_system`;
  if (!n) throw new ApiError(409, "다시 정리할 메시지가 없어요.");
  const family = (await sql`SELECT id FROM uploads WHERE id = ${src} OR reanalysis_of = ${src}`).map((r) => r.id as string);
  const hide = await sql`
    SELECT 'task' AS entity, id FROM tasks t WHERE upload_id = ANY(${family}::uuid[]) AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM extractions x WHERE x.id = t.source_extraction_id AND x.decided_by IS NOT NULL)
    UNION ALL SELECT 'decision', id FROM decisions d WHERE upload_id = ANY(${family}::uuid[]) AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL
      AND NOT EXISTS (SELECT 1 FROM extractions x WHERE x.id = d.source_extraction_id AND x.decided_by IS NOT NULL)
    UNION ALL SELECT 'topic_note', id FROM topic_notes WHERE upload_id = ANY(${family}::uuid[]) AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL
    UNION ALL SELECT 'topic', id FROM topics WHERE upload_id = ANY(${family}::uuid[]) AND reverted_at IS NULL AND origin = 'ai' AND edited_by IS NULL`;
  const clar = await sql`SELECT id FROM clarifications WHERE upload_id = ANY(${family}::uuid[]) AND status = 'open'`;
  const pendEx = (await sql`SELECT id FROM extractions WHERE upload_id = ANY(${family}::uuid[]) AND status = 'pending'`).map((r) => r.id as string);
  const pendPr = (await sql`
    SELECT p.id FROM proposals p WHERE p.team_id = ${teamId} AND p.status = 'pending'
      AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.id = ANY(p.evidence_message_ids) AND m.upload_id = ${src})`).map((r) => r.id as string);
  const [{ id: runId }] = await sql`SELECT gen_random_uuid() AS id`;
  const [{ id: newUpload }] = await sql`SELECT gen_random_uuid() AS id`;
  const now = new Date().toISOString();
  const logs: LogInput[] = [];
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`,
    sql`INSERT INTO uploads (id, team_id, uploaded_by, format, total_lines, new_messages, duplicates, parse_failures, masked_count, reanalysis_of, stage)
        VALUES (${newUpload}, ${teamId}, ${actor.id}, ${u.format}, ${u.total_lines}, ${u.new_messages}, ${u.duplicates}, ${u.parse_failures}, ${u.masked_count}, ${src}, 'saved')`,
    sql`INSERT INTO ai_runs (id, team_id, kind, upload_id, new_upload_id, summary, created_by) VALUES (${runId}, ${teamId}, 'reanalyze', ${src}, ${newUpload}, ${JSON.stringify({ hidden: hide.length, messages: n, closedExtractions: pendEx, closedProposals: pendPr })}, ${actor.id})`,
    sql`UPDATE chat_messages SET analyzed_at = NULL WHERE upload_id = ${src}`,
    sql`UPDATE extractions SET status = 'rejected', decided_by = ${actor.id}, decided_at = now() WHERE id = ANY(${pendEx}::uuid[]) AND status = 'pending'`,
    sql`UPDATE proposals SET status = 'rejected', decided_by = ${actor.id}, decided_at = now() WHERE id = ANY(${pendPr}::uuid[]) AND status = 'pending'`,
  ];
  for (const h of hide) {
    const s = setRow(sql, h.entity as Entity, h.id as string, { reverted_at: now });
    if (s) q.push(s);
    logs.push({ teamId, entity: h.entity as Entity, entityId: h.id as string, action: "update", before: { reverted_at: null }, after: { reverted_at: now }, actor: actor.id, uploadId: null, runId: runId as string });
  }
  for (const c of clar) {
    q.push(setRow(sql, "clarification", c.id as string, { status: "dismissed", answered_at: now }));
    logs.push({ teamId, entity: "clarification", entityId: c.id as string, action: "update", before: { status: "open", answered_at: null }, after: { status: "dismissed" }, actor: actor.id, uploadId: null, runId: runId as string });
  }
  const lq = insertLogs(sql, logs);
  if (lq) q.push(lq);
  await sql.transaction(q.filter(Boolean) as never);
  return { runId: runId as string, uploadId: newUpload as string, hidden: hide.length, messages: n as number };
}

// ── 정리 실행 되돌리기 ──
export async function revertRun(teamId: string, runId: string, actor: Actor) {
  const sql = db();
  const [r] = await sql`SELECT id, kind, new_upload_id, reverted_at, summary FROM ai_runs WHERE id = ${runId} AND team_id = ${teamId}`;
  if (!r) throw notFound("정리 기록");
  if (r.reverted_at) throw new ApiError(409, "이미 되돌렸어요.");
  let fromUpload = { reverted: 0, skipped: 0 };
  if (r.kind === "reanalyze" && r.new_upload_id) {
    const [nu] = await sql`SELECT reverted_at FROM uploads WHERE id = ${r.new_upload_id}`;
    if (nu && !nu.reverted_at) fromUpload = await revertUpload(r.new_upload_id as string, actor);
  }
  const entries = await sql`
    SELECT c.id, c.entity, c.entity_id, c.action, c.before,
           EXISTS (SELECT 1 FROM change_log l WHERE l.entity = c.entity AND l.entity_id = c.entity_id AND l.id > c.id AND l.run_id IS DISTINCT FROM ${runId}::uuid) AS touched
    FROM change_log c WHERE c.run_id = ${runId} ORDER BY c.id DESC`;
  const q: unknown[] = [sql`SELECT pg_advisory_xact_lock(hashtext(${teamId}))`];
  const logs: LogInput[] = [];
  let reverted = 0, skipped = 0;
  const done = new Set<string>();
  for (const e of entries) {
    const key = `${e.entity}:${e.entity_id}`;
    if (done.has(key)) continue;
    done.add(key);
    if (e.touched) { skipped++; continue; }
    const entity = e.entity as Entity;
    const set: Row = e.action === "create" ? (entity === "clarification" ? { status: "dismissed", answered_at: new Date().toISOString() } : { reverted_at: new Date().toISOString() }) : ((e.before as Row | null) ?? {});
    const s = setRow(sql, entity, e.entity_id as string, set);
    if (!s) continue;
    q.push(s);
    logs.push({ teamId, entity, entityId: e.entity_id as string, action: "revert", before: null, after: set, actor: actor.id, uploadId: null, runId });
    reverted++;
  }
  // 다시 정리할 때 닫았던 반영 대기 후보·제안을 다시 연다(그 사이 사람이 결정한 것은 그대로)
  const sm = (r.summary as { closedExtractions?: string[]; closedProposals?: string[] }) ?? {};
  if (sm.closedExtractions?.length) q.push(sql`UPDATE extractions SET status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = ANY(${sm.closedExtractions}::uuid[]) AND status = 'rejected' AND decided_at <= (SELECT created_at FROM ai_runs WHERE id = ${runId}) + interval '1 minute'`);
  if (sm.closedProposals?.length) q.push(sql`UPDATE proposals SET status = 'pending', decided_by = NULL, decided_at = NULL WHERE id = ANY(${sm.closedProposals}::uuid[]) AND status = 'rejected' AND decided_at <= (SELECT created_at FROM ai_runs WHERE id = ${runId}) + interval '1 minute'`);
  q.push(sql`UPDATE ai_runs SET reverted_at = now(), reverted_by = ${actor.id} WHERE id = ${runId}`);
  const lq = insertLogs(sql, logs);
  if (lq) q.push(lq);
  await sql.transaction(q as never);
  return { reverted: reverted + fromUpload.reverted, skipped: skipped + fromUpload.skipped, note: skipped + fromUpload.skipped ? `${skipped + fromUpload.skipped}개는 그 뒤에 고쳐져서 그대로 뒀어요.` : "모두 되돌렸어요." };
}

/* eslint-disable @typescript-eslint/ban-ts-comment -- 기록용 1회 스크립트(아래 설명) */
// @ts-nocheck -- 이미 실행을 마친 1회용 이전 스크립트(P3 체크포인트 5). B안 통합 P8에서 반영 규칙(planApply)이 '후보 → 승인'으로 바뀌어
// 지금 코드로는 맞지 않으므로 다시 실행하지 않는다(아래에서 바로 멈춤). 기록용으로만 남긴다.
// 리디자인 v2 기존 데이터 이전(PROGRESS.md 체크포인트 4 이전안). 지우는 문장(DROP·TRUNCATE·DELETE FROM)은 쓰지 않는다.
// 1) 메시지: 저장된 원문으로 예전 중복 키(SHA-256)를 다시 계산해 맞는지 확인 → 같은 재료로 HMAC 키(DEDUPE_HMAC_KEY)로 바꾸고 본문을 가린 글로 바꿈
// 2) 의미 검색 문서: 요약·검색용 글을 같은 규칙으로 가림(벡터는 그대로 — 다시 만들려면 AI 호출이 필요)
// 3) 승인 대기 추출 후보: AI를 다시 부르지 않고 새 규칙으로 반영(주제 → '주제 없이' 논의, 쟁점·미결정 → 쟁점, 결정 → 결정), 'AI 정리'·change_log 생성 기록, 후보는 '승인됨(자동)'
// 사용법: node scripts/migrate-v2.ts           → 바꾸지 않고 개수만(확인)
//         node scripts/migrate-v2.ts --apply   → 먼저 scripts/backup-db.ts로 백업하고, 성공하면 한 트랜잭션으로 이전 + 전후 개수 비교
// 내용은 출력하지 않는다(개수만).
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { dedupeKey } from "../lib/parser/kakao.ts";
import { maskSensitive } from "../lib/privacy/mask.ts";
import { planApply } from "../lib/analysis/apply.ts";
import type { Candidate } from "../lib/analysis/extract.ts";

console.error("이 이전 스크립트는 이미 실행을 마쳤고, P8 이후 반영 규칙과 맞지 않아 다시 실행하지 않아요.");
process.exit(1);
const env = parseEnv(readFileSync(".env.local", "utf8"));
const KEY = env.DEDUPE_HMAC_KEY;
if (!KEY) { console.error("DEDUPE_HMAC_KEY가 없어요."); process.exit(1); }
const sql = neon(env.DATABASE_URL!);
const apply = process.argv.includes("--apply");

const minuteKst = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

async function counts() {
  const [c] = await sql`
    SELECT (SELECT count(*)::int FROM chat_messages) AS messages, (SELECT count(DISTINCT (team_id, dedupe_key))::int FROM chat_messages) AS keys,
           (SELECT count(*)::int FROM chat_messages WHERE masked_count > 0) AS masked_msgs,
           (SELECT count(*)::int FROM extractions WHERE status = 'pending') AS pending, (SELECT count(*)::int FROM extractions) AS extractions,
           (SELECT count(*)::int FROM decisions) AS decisions, (SELECT count(*)::int FROM topic_notes) AS notes, (SELECT count(*)::int FROM tasks) AS tasks,
           (SELECT count(*)::int FROM segment_docs) AS segment_docs, (SELECT count(*)::int FROM change_log) AS change_log, (SELECT count(*)::int FROM users) AS users, (SELECT count(*)::int FROM teams) AS teams`;
  return c as Record<string, number>;
}

// ── 1) 메시지 ──
const msgs = await sql`SELECT id, team_id, sent_at, sender_name, content, dedupe_key, upload_id FROM chat_messages ORDER BY team_id, sent_at, id`;
const ordinal = new Map<string, number>();
const updates: { id: string; key: string; content: string; masked: number; upload: string | null }[] = [];
let matched = 0, unmatched = 0, already = 0;
for (const m of msgs) {
  const minute = minuteKst(new Date(m.sent_at as string));
  const g = `${m.team_id}\u0001${minute}\u0001${m.sender_name}\u0001${m.content}`;
  const n = ordinal.get(g) ?? 0;
  ordinal.set(g, n + 1);
  const oldKey = dedupeKey(minute, m.sender_name as string, m.content as string, n);
  const newKey = dedupeKey(minute, m.sender_name as string, m.content as string, n, KEY);
  if (m.dedupe_key === newKey) { already++; continue; }
  if (m.dedupe_key === oldKey) matched++; else unmatched++;
  const mk = maskSensitive(m.content as string);
  // 예전 키와 맞지 않는 메시지(점검용 수동 키 등)는 키를 그대로 두고 본문만 가린다
  updates.push({ id: m.id as string, key: m.dedupe_key === oldKey ? newKey : (m.dedupe_key as string), content: mk.text, masked: mk.count, upload: (m.upload_id as string | null) ?? null });
}
const maskedTotal = updates.reduce((a, u) => a + u.masked, 0);

// ── 2) 의미 검색 문서 ──
const segs = await sql`SELECT id, summary, embedding_text FROM segment_docs`;
const segUpdates = segs.map((s) => ({ id: s.id as string, summary: maskSensitive(s.summary as string), text: maskSensitive(s.embedding_text as string) })).filter((s) => s.summary.count + s.text.count > 0);

// ── 3) 승인 대기 추출 후보 ──
const exs = await sql`SELECT id, team_id, upload_id, kind, content, evidence_message_ids FROM extractions WHERE status = 'pending' ORDER BY created_at`;
type Ex = { id: string; team_id: string; upload_id: string | null; kind: string; content: Record<string, unknown>; evidence_message_ids: string[] };
const byTeam = new Map<string, Ex[]>();
for (const e of exs as Ex[]) byTeam.set(e.team_id, [...(byTeam.get(e.team_id) ?? []), e]);
const plans = [...byTeam.entries()].map(([teamId, list]) => {
  const candidates: Candidate[] = list.filter((e) => ["topic", "issue", "decision", "undecided"].includes(e.kind)).map((e) => ({
    kind: e.kind as Candidate["kind"],
    content: e.kind === "topic" ? { summary: String(e.content.summary ?? "").slice(0, 300) } : { content: String(e.content.content ?? e.content.summary ?? ""), summary: String(e.content.summary ?? "") },
    evidenceMessageIds: e.evidence_message_ids,
    topicRef: null,
  }));
  const tasks = list.filter((e) => e.kind === "task").length;
  const plan = planApply(candidates, { teamId, uploadId: list[0].upload_id ?? "", messages: new Map(), existingTasks: new Map(), askedSoFar: 0, newId: randomUUID });
  return { teamId, uploadId: list[0].upload_id, ids: list.map((e) => e.id), plan, skippedTasks: tasks };
});

const before = await counts();
console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", before }));
console.log(JSON.stringify({ messages: { toUpdate: updates.length, oldKeyMatched: matched, oldKeyUnmatched: unmatched, alreadyHmac: already, masked: maskedTotal }, segmentDocsToMask: segUpdates.length,
  extractions: plans.map((p) => ({ notes: p.plan.notes.length, decisions: p.plan.decisions.length, topics: p.plan.topics.length, tasks: p.plan.tasks.length, skippedTasks: p.skippedTasks, candidates: p.ids.length })) }));
if (!apply) process.exit(0);
if (!updates.length && !segUpdates.length && !plans.length) { console.log("바꿀 것이 없어요(이미 이전됨)."); process.exit(0); }

// ── 백업(실패하면 멈춤) ──
let dir = "";
try {
  const out = execFileSync("node", ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "scripts/backup-db.ts"], { encoding: "utf8" }).trim().split("\n");
  dir = out[out.length - 1];
  if (!existsSync(`${dir}/_counts.json`)) throw new Error("백업 파일 없음");
  const bc = JSON.parse(readFileSync(`${dir}/_counts.json`, "utf8")) as Record<string, number>;
  if (bc.chat_messages !== before.messages || bc.extractions !== before.extractions) throw new Error("백업 행 수가 지금과 달라요");
} catch (e) {
  console.error(`백업 실패 — 이전하지 않아요: ${(e as Error).message}`);
  process.exit(1);
}
console.log(`백업 완료: ${dir}`);

// ── 한 트랜잭션으로 이전 ──
const q: unknown[] = [];
if (updates.length) q.push(sql`
  UPDATE chat_messages m SET dedupe_key = x.k, content = x.c, masked_count = x.n
  FROM unnest(${updates.map((u) => u.id)}::uuid[], ${updates.map((u) => u.key)}::text[], ${updates.map((u) => u.content)}::text[], ${updates.map((u) => u.masked)}::smallint[]) AS x(i, k, c, n)
  WHERE m.id = x.i`);
const perUpload = new Map<string, number>();
for (const u of updates) if (u.upload) perUpload.set(u.upload, (perUpload.get(u.upload) ?? 0) + u.masked);
if (perUpload.size) q.push(sql`
  UPDATE uploads SET masked_count = x.n FROM unnest(${[...perUpload.keys()]}::uuid[], ${[...perUpload.values()]}::int[]) AS x(i, n) WHERE uploads.id = x.i`);
for (const s of segUpdates) q.push(sql`UPDATE segment_docs SET summary = ${s.summary.text}, embedding_text = ${s.text.text} WHERE id = ${s.id}`);
for (const p of plans) {
  const { plan, teamId, uploadId } = p;
  if (plan.notes.length) q.push(sql`
    INSERT INTO topic_notes (id, team_id, topic_id, content, evidence_message_ids, origin, upload_id)
    SELECT i, ${teamId}, NULL, c, string_to_array(e, ',')::uuid[], 'ai', ${uploadId}
    FROM unnest(${plan.notes.map((x) => x.id)}::uuid[], ${plan.notes.map((x) => x.content)}::text[], ${plan.notes.map((x) => x.evidence.join(","))}::text[]) AS x(i, c, e)`);
  if (plan.decisions.length) q.push(sql`
    INSERT INTO decisions (id, team_id, topic_id, content, kind, evidence_message_ids, origin, upload_id)
    SELECT i, ${teamId}, NULL, c, k, string_to_array(e, ',')::uuid[], 'ai', ${uploadId}
    FROM unnest(${plan.decisions.map((x) => x.id)}::uuid[], ${plan.decisions.map((x) => x.content)}::text[], ${plan.decisions.map((x) => x.kind)}::text[], ${plan.decisions.map((x) => x.evidence.join(","))}::text[]) AS x(i, c, k, e)`);
  const logs = plan.log.filter((l) => l.entity === "topic_note" || l.entity === "decision");
  if (logs.length) q.push(sql`
    INSERT INTO change_log (team_id, entity, entity_id, action, before, after, actor_user_id, upload_id)
    SELECT ${teamId}, e, i, 'create', NULL, f::jsonb, NULL, ${uploadId}
    FROM unnest(${logs.map((l) => l.entity)}::text[], ${logs.map((l) => l.entityId)}::uuid[], ${logs.map((l) => JSON.stringify({ ...l.after, migrated: true }))}::text[]) AS x(e, i, f)`);
  q.push(sql`UPDATE extractions SET status = 'approved', decided_at = now(), decided_by = NULL WHERE id = ANY(${p.ids}::uuid[]) AND status = 'pending'`);
}
await sql.transaction(q as never);

const after = await counts();
const expectNotes = plans.reduce((a, p) => a + p.plan.notes.length, 0), expectDec = plans.reduce((a, p) => a + p.plan.decisions.length, 0);
const checks = {
  "메시지 수 그대로": after.messages === before.messages,
  "중복 키 고유(메시지 수 = 키 수)": after.keys === after.messages,
  "사용자·팀 수 그대로": after.users === before.users && after.teams === before.teams,
  "업무 수 그대로": after.tasks === before.tasks,
  "후보 모두 처리(대기 0)": after.pending === 0 && after.extractions === before.extractions,
  "논의 메모 = 변환 수": after.notes === before.notes + expectNotes,
  "결정·쟁점 = 변환 수": after.decisions === before.decisions + expectDec,
  "change_log 생성 기록": after.change_log === before.change_log + expectNotes + expectDec,
};
console.log(JSON.stringify({ after, checks }));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);

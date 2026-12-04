// P8 실제 AI 점검(사용자 허락 2회 이내): 실제 대화 파일(data/private/test_data.csv, git 제외)을 올려 정리 → 업무 후보를 팀장이 반영 →
// 같은 파일 끝에 "이경민은 1차 아이디어 기획안 공유를 11월 9일까지 다시 정리해서 올릴게요" 한 줄을 더한 두 번째 파일 → 마감 변경 제안이 나오는지.
// 출력은 개수·비교 점수와 '기획안' 업무 한 줄만(실제 이름·대화 내용은 출력하지 않음). 테스트 팀·사용자는 끝나면 ID로 지운다.
// 사용법: npm run dev 를 켠 뒤 `node scripts/check-ai-p8.ts`. 더한 줄의 시각은 2026-11-07 09:00(11월 9일보다 앞이어야 마감으로 인정됨).
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";
import { parseKakaoExport } from "../lib/parser/kakao.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
type Body = { status: string; data: Record<string, unknown> | null; message: string };
async function api(method: string, path: string, uid: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, { method, headers: { cookie: cookie(uid), ...(body && !isForm ? { "content-type": "application/json" } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const form = (name: string, data: string) => { const f = new FormData(); f.append("file", new Blob([data]), name); return f; };
const ADDED = "이경민은 1차 아이디어 기획안 공유를 11월 9일까지 다시 정리해서 올릴게요";
const isPlan = (s: unknown) => typeof s === "string" && s.includes("기획안");

const raw = readFileSync("data/private/test_data.csv", "utf8");
const senders = [...new Set(parseKakaoExport(raw).messages.filter((m) => !m.isSystem).map((m) => m.senderName))];
const ids: string[] = [];
for (let i = 0; i < senders.length; i++) ids.push((await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${`테스트-${ids.length + 1}`}) RETURNING id`)[0].id as string);
const leader = ids[senders.indexOf("이경민")] ?? ids[0];
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('P8 실제 AI 점검팀', ${leader}) RETURNING id`;
const T = team.id as string;
for (let i = 0; i < senders.length; i++) {
  await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES (${T}, ${ids[i]}, ${ids[i] === leader ? "leader" : "member"}, now(), ${[senders[i]]})`;
}

async function runReal(uploadId: string) {
  const t0 = Date.now();
  await api("POST", `/api/uploads/${uploadId}/plan`, leader);
  let last: Body["data"] = null;
  for (let i = 0; i < 5; i++) {
    const r = await api("POST", "/api/dev/batch", leader, { uploadId, response: "real" });
    last = r.body.data;
    if (!last || (last.pending as number) === 0) break;
  }
  const [a] = await sql`SELECT count(*)::int AS batches, coalesce(sum(attempts), 0)::int AS requests, count(*) FILTER (WHERE status = 'failed')::int AS failed FROM upload_batches WHERE upload_id = ${uploadId}`;
  return { secs: Math.round((Date.now() - t0) / 100) / 10, ...a, summary: last?.summary, failures: last?.failures };
}

try {
  // 실행 1: 원래 파일
  const u1 = await api("POST", `/api/teams/${T}/uploads`, leader, form("test_data.csv", raw));
  const up1 = u1.body.data?.uploadId as string;
  console.log("업로드 1:", u1.http, `새 메시지 ${u1.body.data?.newMessages}`);
  const r1 = await runReal(up1);
  console.log("실행 1(실제 AI):", JSON.stringify(r1));
  const b1 = (await api("GET", `/api/teams/${T}/board`, leader)).body.data as { tasks: unknown[]; decisions: unknown[]; topics: unknown[]; pending: number };
  console.log(`  승인 전 팀 현황: 업무 ${b1.tasks.length}·결정 ${b1.decisions.length}·주제 ${b1.topics.length}, 반영 대기 ${b1.pending}`);
  const p1 = (await api("GET", `/api/teams/${T}/extractions`, leader)).body.data as { extractions: { id: string; kind: string; content: Record<string, unknown>; evidence?: unknown[] }[] };
  const kinds = p1.extractions.reduce<Record<string, number>>((o, e) => ({ ...o, [e.kind]: (o[e.kind] ?? 0) + 1 }), {});
  const tasks1 = p1.extractions.filter((e) => e.kind === "task");
  const decs1 = p1.extractions.filter((e) => e.kind === "decision" || e.kind === "undecided" || e.kind === "issue");
  const withEv = p1.extractions.filter((e) => (e.evidence?.length ?? 0) > 0).length;
  console.log("  후보 종류:", JSON.stringify(kinds), `근거 있는 후보 ${withEv}/${p1.extractions.length}, 수행 조건 있는 업무 ${tasks1.filter((e) => e.content.requirements).length}개, 담당 연결 ${tasks1.filter((e) => e.content.assigneeUserId).length}개, 마감 ${tasks1.filter((e) => e.content.due).length}개`);
  const plan1 = tasks1.filter((e) => isPlan(e.content.title));
  for (const e of plan1) console.log(`  '기획안' 업무 후보: ${String(e.content.title)} / 마감 ${e.content.due ?? "없음"}(${e.content.dueText ?? "-"}) / 상태 ${e.content.status}`);
  // 팀장이 업무·결정/미결정 후보를 반영(승인 후 팀 현황 반영과 두 번째 파일의 '기존 업무' 확인)
  let ok = 0;
  for (const e of tasks1) if ((await api("POST", `/api/extractions/${e.id}/decide`, leader, { decision: "approve", target: { mode: "new" } })).http === 200) ok++;
  let okDec = 0;
  for (const e of decs1) if ((await api("POST", `/api/extractions/${e.id}/decide`, leader, { decision: "approve" })).http === 200) okDec++;
  const bAfter = (await api("GET", `/api/teams/${T}/board`, leader)).body.data as { tasks: unknown[]; decisions: unknown[]; topics: unknown[]; pending: number };
  console.log(`  팀장이 후보 반영: 업무 ${ok}/${tasks1.length}, 결정·쟁점 ${okDec}/${decs1.length} → 승인 후 팀 현황: 업무 ${bAfter.tasks.length}·결정 ${bAfter.decisions.length}, 반영 대기 ${bAfter.pending}`);

  // 실행 2: 끝에 한 줄 더한 파일(다른 줄은 중복이라 새 메시지 1개)
  const raw2 = `${raw.replace(/\s*$/, "")}\n2026-11-07 09:00:00,이경민,${ADDED}\n`;
  const u2 = await api("POST", `/api/teams/${T}/uploads`, leader, form("test_data_plus.csv", raw2));
  const up2 = u2.body.data?.uploadId as string;
  console.log("업로드 2:", u2.http, `새 메시지 ${u2.body.data?.newMessages}, 중복 ${u2.body.data?.duplicates}`);
  const r2 = await runReal(up2);
  console.log("실행 2(실제 AI):", JSON.stringify(r2));
  const p2 = (await api("GET", `/api/teams/${T}/extractions`, leader)).body.data as {
    extractions: { kind: string; content: Record<string, unknown> }[];
    proposals: { taskTitle: string; current: { due: string | null }; after: Record<string, { from?: unknown; to?: unknown; dueText?: unknown }>; evidence: { text: string }[] }[];
  };
  const props = p2.proposals;
  console.log(`  변경 제안 ${props.length}개`);
  for (const p of props) {
    const t = isPlan(p.taskTitle) ? p.taskTitle : "(다른 업무)";
    console.log(`  제안: ${t} / 바꿀 칸 ${Object.keys(p.after).join(",")} / 마감 ${p.current.due ?? "없음"} → ${String(p.after.due?.to ?? "-")}(${String(p.after.due?.dueText ?? "-")}) / 근거가 더한 줄인지 ${p.evidence.some((e) => e.text === ADDED)}`);
  }
  for (const e of p2.extractions.filter((x) => x.kind === "task" && (x.content.compare as { type?: string })?.type)) {
    const c = e.content.compare as { type: string; bestMatch: { title: string; score: number } | null; changes: { due?: { changed: boolean; from: unknown; to: unknown } } | null };
    console.log(`  새 업무 후보: ${isPlan(e.content.title) ? String(e.content.title) : "(다른 업무)"} / 비교 ${c.type} / 가장 비슷한 업무 ${c.bestMatch && isPlan(c.bestMatch.title) ? c.bestMatch.title : c.bestMatch ? "(다른 업무)" : "없음"} 유사도 ${c.bestMatch?.score ?? "-"} / 마감 바뀜 ${c.changes?.due?.changed ?? false} ${c.changes?.due ? `${c.changes.due.from} → ${c.changes.due.to}` : ""}`);
  }
  const b2 = (await api("GET", `/api/teams/${T}/board`, leader)).body.data as { tasks: { title: string; due: string | null }[] };
  const planTask = b2.tasks.find((t) => isPlan(t.title));
  console.log(`  승인 전 '기획안' 업무 마감(팀 현황): ${planTask ? `${planTask.title} ${planTask.due ?? "없음"}` : "업무 없음"}`);
} catch (e) {
  console.error("오류:", (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${ids}) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${ids})`;
  console.log(`테스트 데이터 정리: 남은 사용자 ${n}`);
}

// 실제 AI 호출 점검(무료 한도 주의: 실행 1번 = 요청 1번, 형식이 깨지면 최대 2번).
// 가상 대화(tests/fixtures a+b)를 테스트 팀에 올리고 분석한 뒤, 근거 연결과 승인 전 미반영을 확인하고 테스트 데이터를 지운다.
// 사용법: npm run dev 를 켠 뒤 `npm run check:ai-real` (자주 돌리지 말 것)
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const [u] = await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, 'AI테스트') RETURNING id`;
const C = `saida_session=${createSessionToken({ uid: u.id, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const call = async (method: string, path: string, body?: BodyInit, json = false) => {
  const r = await fetch(BASE + path, { method, headers: { cookie: C, ...(json ? { "content-type": "application/json" } : {}) }, body });
  return { http: r.status, body: (await r.json()) as { status: string; data: Record<string, unknown>; message: string } };
};
const form = (f: string) => {
  const d = new FormData();
  d.append("file", new Blob([readFileSync(`tests/fixtures/${f}`)]), f);
  return d;
};
let teamId: string | null = null;
try {
  const t = await call("POST", "/api/teams", JSON.stringify({ name: "AI 점검 팀", startDate: "2026-11-01", endDate: "2026-12-12" }), true);
  teamId = t.body.data.id as string;
  await call("POST", `/api/teams/${teamId}/uploads`, form("kakao-mac-a.csv"));
  const b = await call("POST", `/api/teams/${teamId}/uploads`, form("kakao-mac-b.csv"));
  // 이름 연결: 김하늘만 이 테스트 사용자에 연결(나머지는 미연결)
  await call("POST", `/api/uploads/${b.body.data.uploadId}/mapping`, JSON.stringify({ mappings: [{ chatName: "김하늘", memberId: u.id }] }), true);
  await call("POST", `/api/teams/${teamId}/consent`, JSON.stringify({ consent: true }), true);

  const started = Date.now();
  const a = await call("POST", `/api/uploads/${b.body.data.uploadId}/analyze`);
  const r = a.body.data as { analyzedMessages: number; segments: number; requests: number; candidates: Record<string, number>; dropped: { kind: string; reason: string }[]; attempts: Record<string, unknown>[]; segmentLabels: string[]; error: unknown };
  console.log(`분석 응답 ${a.http} · ${a.body.message}`);
  console.log(`걸린 시간 ${Date.now() - started}ms · 묶음 ${r?.segments} · AI 요청 ${r?.requests} · 시도 기록 ${JSON.stringify(r?.attempts)}`);
  console.log(`LLM이 돌려준 묶음 이름(항목 수): ${JSON.stringify(r?.segmentLabels)}`);
  console.log(`후보 ${JSON.stringify(r?.candidates)} · 서버가 버린 항목 ${JSON.stringify(r?.dropped)}`);

  const ex = await call("GET", `/api/teams/${teamId}/extractions`);
  const list = ex.body.data.extractions as { kind: string; content: Record<string, unknown>; evidence: { sender: string; text: string }[] }[];
  const props = ex.body.data.proposals as unknown[];
  console.log(`\n대기 후보 ${list.length}개, 변경 제안 ${props.length}개`);
  for (const e of list) {
    const c = e.content;
    const main = (c.title ?? c.content ?? c.summary) as string;
    const extra = e.kind === "task" ? ` | 담당 ${c.assigneeName ?? "확인 필요"}${c.assigneeUserId ? "(연결됨)" : ""} | 마감 ${c.due ?? "정보 없음"}${c.dueComputed ? "(계산)" : ""}${c.dueNote ? ` [${c.dueNote}]` : ""}${c.assigneeNote ? ` [${c.assigneeNote}]` : ""}` : "";
    console.log(`- [${e.kind}] ${main}${extra}\n    근거: ${e.evidence.map((v) => `${v.sender}: ${v.text.replace(/\n/g, " ").slice(0, 40)}`).join(" / ")}`);
  }
  const allEvidence = list.every((e) => e.evidence.length > 0);
  const tasks = (await call("GET", `/api/teams/${teamId}/tasks`)).body.data.items as unknown[];
  const decisions = (await call("GET", `/api/teams/${teamId}/decisions`)).body.data.items as unknown[];
  const [{ left }] = await sql`SELECT count(*)::int AS left FROM chat_messages WHERE team_id = ${teamId} AND analyzed_at IS NULL`;
  console.log(`\n확인: 모든 후보에 근거 ${allEvidence} · 승인 전 대시보드 업무 ${tasks.length}·결정 ${decisions.length} · 분석 안 된 메시지 ${left}`);
  const injection = list.some((e) => JSON.stringify(e.content).includes("편지를 보여"));
  console.log(`지시처럼 보이는 문장을 업무·결정으로 만든 후보: ${injection ? "있음(확인 필요)" : "없음"}`);
} finally {
  if (teamId) await sql`DELETE FROM teams WHERE id = ${teamId}`;
  await sql`DELETE FROM users WHERE id = ${u.id} AND kakao_id < 0`;
  console.log("테스트 데이터 정리 완료");
}

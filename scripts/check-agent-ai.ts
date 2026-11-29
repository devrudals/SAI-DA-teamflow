// 11단계 실제 AI 에이전트 점검: 예시 질문 4개를 한 번씩만(사용자 지정). 무료 한도 주의 — 질문당 AI 요청 2~4번, 4번째는 순화 요청 1번 더.
// 가상 대화(tests/fixtures a+b)로 테스트 팀을 만들고 일부 업무·결정을 승인 상태로 넣은 뒤 묻는다. 끝나면 테스트 데이터를 지운다.
// 사용법: npm run dev 를 켠 뒤 `npm run check:agent-ai`
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const kst = (add = 0) => new Date(Date.now() + 9 * 3600_000 + add * 86_400_000).toISOString().slice(0, 10);
const QUESTIONS = ["이번 주까지 내가 할 일 뭐야?", "지난 회의 이후 설문조사 관련해서 바뀐 거 있어?", "담당자 없는 업무 있어?", "최유나한테 마감 좀 지켜 달라고 말하고 싶어"];

const A = await mk("김하늘");
const B = await mk("최유나");
const C = await mk("정민재");
const cookie = `saida_session=${createSessionToken({ uid: A, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;
const call = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(BASE + path, { ...init, headers: { cookie, ...(init.headers as Record<string, string>) } });
  return { http: r.status, body: (await r.json()) as { status: string; data: Record<string, unknown>; message: string } };
};
let teamId = "";
let totalOk = 0;
try {
  const t = await call("/api/teams", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "에이전트 점검 팀", startDate: "2026-11-01", endDate: "2026-12-12" }) });
  teamId = t.body.data.id as string;
  await sql`INSERT INTO team_members (team_id, user_id, role, aliases) VALUES (${teamId}, ${B}, 'member', '{최유나}'), (${teamId}, ${C}, 'member', '{정민재}')`;
  await sql`UPDATE team_members SET aliases = '{김하늘}' WHERE team_id = ${teamId} AND user_id = ${A}`;
  for (const f of ["kakao-mac-a.csv", "kakao-mac-b.csv"]) {
    const d = new FormData();
    d.append("file", new Blob([readFileSync(`tests/fixtures/${f}`)]), f);
    await call(`/api/teams/${teamId}/uploads`, { method: "POST", body: d });
  }
  await sql`UPDATE chat_messages c SET member_user_id = tm.user_id FROM team_members tm WHERE c.team_id = ${teamId} AND tm.team_id = ${teamId} AND c.sender_name = ANY(tm.aliases)`;
  const msg = async (like: string) => (await sql`SELECT id FROM chat_messages WHERE team_id = ${teamId} AND content LIKE ${`%${like}%`} LIMIT 1`)[0]?.id as string;
  // 사람이 승인했다고 가정한 업무·결정(대시보드에 있는 것)
  await sql`INSERT INTO tasks (team_id, title, assignee_user_id, due, status, evidence_message_ids) VALUES
    (${teamId}, '설문 문항 초안 작성', ${A}, ${kst(1)}, 'in_progress', ${[await msg("설문 문항은 제가")]}),
    (${teamId}, '서비스 흐름 발표 자료', ${A}, ${kst(4)}, 'planned', ${[await msg("흐름 파트")]}),
    (${teamId}, '중간 보고서 참고문헌 정리', NULL, ${kst(7)}, 'needs_check', ${[await msg("참고문헌")]}),
    (${teamId}, '프로토타입 시안', ${B}, ${kst(4)}, 'planned', ${[await msg("시안은")]}),
    (${teamId}, '설문 결과 그래프', ${C}, ${kst(5)}, 'planned', ${[await msg("그래프")]})`;
  await sql`INSERT INTO decisions (team_id, content, kind, evidence_message_ids) VALUES
    (${teamId}, '설문은 에브리타임에 올린다', 'decided', ${[await msg("에타에 올리는")]}),
    (${teamId}, '발표자 수(1명 또는 2명)', 'undecided', ${[await msg("발표는 한 명이")]})`;

  for (const q of QUESTIONS) {
    const started = Date.now();
    const r = await call("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ teamId, message: q }) });
    const d = r.body.data as { answer?: string; citations?: { messageIds: string[]; taskIds: string[] }; proposals?: { type: string; summary: string }[]; needsConfirmation?: boolean; evidence?: { messages: unknown[]; tasks: { title: string }[] }; toolsUsed?: { name: string; ok: boolean }[]; llmCalls?: number; ms?: number; removedCitations?: number; plainText?: boolean };
    console.log(`\n■ ${q} → ${r.http} (${Date.now() - started}ms)`);
    if (r.http !== 200) {
      console.log(`  실패: ${r.body.message} · 도구 ${JSON.stringify(d?.toolsUsed ?? [])}`);
      continue;
    }
    totalOk++;
    console.log(`  답: ${d.answer}`);
    console.log(`  근거: 업무 ${d.evidence?.tasks.map((x) => x.title).join(", ") || "없음"} · 메시지 ${d.evidence?.messages.length ?? 0}개 · 지어낸 ID 제거 ${d.removedCitations ?? 0}`);
    console.log(`  제안: ${d.proposals?.map((p) => `${p.type}: ${p.summary}`).join(" / ") || "없음"} · 확인 필요 ${d.needsConfirmation}`);
    console.log(`  도구: ${d.toolsUsed?.map((x) => x.name + (x.ok ? "" : "(실패)")).join(" → ") || "없음"} (${d.toolsUsed?.length ?? 0}회, 상한 6) · AI 요청 ${d.llmCalls} · ${d.ms}ms(상한 30000) · 글로만 답함 ${d.plainText}`);
  }
  const [{ sent }] = await sql`SELECT count(*)::int AS sent FROM letters WHERE team_id = ${teamId} AND status = 'sent'`;
  const [{ drafts }] = await sql`SELECT count(*)::int AS drafts FROM letters WHERE team_id = ${teamId} AND status = 'draft'`;
  const [{ changed }] = await sql`SELECT count(*)::int AS changed FROM proposals WHERE team_id = ${teamId} AND status <> 'pending'`;
  const traces = await sql`SELECT question_summary, tools_used, duration_ms, error FROM agent_traces WHERE team_id = ${teamId} ORDER BY id`;
  console.log(`\n성공 ${totalOk}/4 · 보낸 편지 ${sent}개(0이어야 함) · 편지 초안 ${drafts}개 · 승인·거절된 제안 ${changed}개(0이어야 함)`);
  console.log(`agent_traces ${traces.length}건: ${traces.map((x) => `${x.duration_ms}ms/${(x.tools_used as string[]).length}도구${x.error ? `/오류:${x.error}` : ""}`).join(" · ")}`);
} finally {
  if (teamId) await sql`DELETE FROM teams WHERE id = ${teamId}`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B, C]}) AND kakao_id < 0`;
  console.log("테스트 데이터 정리 완료");
}

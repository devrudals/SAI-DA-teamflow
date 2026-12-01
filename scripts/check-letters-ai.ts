// 실제 AI 순화 점검(무료 한도 주의: 예시 문장 6개 = 요청 6번, 형식이 깨지면 각 1번 재시도).
// 테스트 팀에서 초안만 만들고(보내지 않음) 결과를 보여 준 뒤 테스트 데이터를 지운다. 사용법: npm run dev 를 켠 뒤 `npm run check:letters-ai`
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";
import { LETTER_SAMPLES } from "../lib/letters/samples.ts";
import { keyTerms } from "../lib/letters/soften.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const mk = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const A = await mk("순화테스트-보냄");
const B = await mk("순화테스트-받음");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('순화 점검 팀', ${A}) RETURNING id`;
await sql`INSERT INTO team_members (team_id, user_id, role) VALUES (${team.id}, ${A}, 'leader'), (${team.id}, ${B}, 'member')`;
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;

let ok = 0;
let keptAll = 0;
try {
  // LIMIT=n 이면 앞의 예시 n개만(실제 AI 호출 횟수를 줄이려고). 기본은 6개 전부
  const limit = Number(process.env.LIMIT ?? LETTER_SAMPLES.length);
  for (const s of LETTER_SAMPLES.slice(0, limit)) {
    const res = await fetch(`${BASE}/api/letters/draft`, {
      method: "POST",
      headers: { cookie: cookie(A), "content-type": "application/json" },
      body: JSON.stringify({ teamId: team.id, text: s.text, recipient: s.toTeam ? { type: "team" } : { type: "member", memberId: B }, anonymous: true }),
    });
    const b = (await res.json()) as { status: string; message: string; data: Record<string, unknown> | null };
    console.log(`\n■ ${s.label} → ${res.status}`);
    console.log(`  원문: ${s.text}`);
    const att = (b.data?.attempts as { model?: string; reason?: string; finishReason?: string }[] | undefined) ?? [];
    console.log(`  시도: ${att.map((a) => `${a.model ?? "?"}/${a.reason ?? "ok"}/${a.finishReason ?? "-"}`).join(" → ") || "(기록 없음)"}`);
    if (res.status !== 201 || !b.data) {
      console.log(`  실패 안내: ${b.message}`);
      continue;
    }
    ok++;
    const d = b.data as { softened: string; changes: { from: string; to: string }[]; keptRequests: string[]; warnings: string[]; risk: { flagged: boolean; reason: string | null } };
    console.log(`  순화본: ${d.softened}`);
    console.log(`  바뀐 부분: ${d.changes.map((c) => `「${c.from}」→「${c.to}」`).join(" / ") || "없음"}`);
    console.log(`  유지한 요청: ${d.keptRequests.join(" / ") || "없음"}`);
    const terms = keyTerms(s.text);
    console.log(`  핵심 표현 ${JSON.stringify(terms)} · 서버 경고: ${d.warnings.join(" / ") || "없음"}`);
    console.log(`  위험 표시: ${d.risk.flagged ? `예 (${d.risk.reason})` : "아니오"}`);
    if (!d.warnings.some((w) => w.includes("핵심 표현"))) keptAll++;
  }
  const inbox = await fetch(`${BASE}/api/letters/inbox`, { headers: { cookie: cookie(B) } }).then((r) => r.json()) as { data: { items: unknown[] } };
  const [{ sent }] = await sql`SELECT count(*)::int AS sent FROM letters WHERE team_id = ${team.id} AND status = 'sent'`;
  console.log(`\n성공 ${ok}/${Math.min(limit, LETTER_SAMPLES.length)} · 핵심 표현 유지 ${keptAll}/${ok} · 승인 전 받는 사람 편지함 ${inbox.data.items.length}개 · 보낸 상태 편지 ${sent}개`);
} finally {
  await sql`DELETE FROM teams WHERE id = ${team.id}`;
  await sql`DELETE FROM users WHERE id = ANY(${[A, B]}) AND kakao_id < 0`;
  console.log("테스트 데이터 정리 완료");
}

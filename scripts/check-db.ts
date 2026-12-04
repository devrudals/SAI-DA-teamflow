// DB 점검: 연결 → 테이블·컬럼 → 제약 조건 테스트(하나의 트랜잭션 안에서 하고 마지막에 ROLLBACK, 데이터가 남지 않음).
// 인증 정보는 출력하지 않는다. 사용법: npm run db:check
import { Pool, neonConfig } from "@neondatabase/serverless";
import { EXPECTED_TABLES, READ_COLUMN_ALLOWED, READ_COLUMN_PATTERN, databaseUrl, safeError } from "./db-common.ts";

neonConfig.webSocketConstructor = WebSocket; // Node 26 내장 WebSocket

const url = databaseUrl();
const pool = new Pool({ connectionString: url });
const results: { name: string; pass: boolean; detail?: string }[] = [];
const check = (name: string, pass: boolean, detail?: string) => results.push({ name, pass, detail });

const client = await pool.connect().catch((e) => {
  console.error("연결 실패:", safeError(e, url));
  process.exit(1);
});

async function counts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of EXPECTED_TABLES) {
    // 테이블 이름은 코드에 고정된 목록에서만 온다(사용자 입력 아님)
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM ${t}`);
    out[t] = rows[0].n;
  }
  return out;
}

// 실패해야 하는 문장: SAVEPOINT 안에서 실행하고 오류 코드를 확인한다
async function expectError(name: string, code: string, text: string, params: unknown[]) {
  await client.query("SAVEPOINT t");
  try {
    await client.query(text, params);
    check(name, false, "막히지 않음");
  } catch (e) {
    const got = (e as { code?: string }).code;
    check(name, got === code, got === code ? `막힘(${code})` : `다른 오류 ${got}`);
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT t");
  }
}

try {
  const { rows: [v] } = await client.query("SELECT current_setting('server_version_num')::int / 10000 AS major");
  check("연결", true, `PostgreSQL ${v.major}`);

  const { rows: tables } = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
  const names = tables.map((r) => r.table_name as string);
  for (const t of EXPECTED_TABLES) check(`테이블 ${t}`, names.includes(t));

  const { rows: cols } = await client.query(
    "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)",
    [EXPECTED_TABLES],
  );
  const readCols = cols.filter((c) => READ_COLUMN_PATTERN.test(c.column_name as string)).map((c) => `${c.table_name}.${c.column_name}`).filter((c) => !READ_COLUMN_ALLOWED.has(c));
  check("읽음 기록 컬럼 없음(전체 테이블)", readCols.length === 0, readCols.join(", ") || undefined);
  const letterCols = cols.filter((c) => c.table_name === "letters").map((c) => c.column_name as string);
  check("letters 원문은 암호화 컬럼만(original_enc)", letterCols.includes("original_enc") && !letterCols.includes("original"));
  const tokenCols = cols.filter((c) => c.table_name === "kakao_tokens").map((c) => c.column_name as string);
  check("kakao_tokens 토큰은 암호화 컬럼만", tokenCols.includes("access_token_enc") && tokenCols.includes("refresh_token_enc") && !tokenCols.some((c) => /^(access|refresh)_token$/.test(c)));
  // file_hash는 파일 전체의 HMAC(되돌릴 수 없는 값)이라 원본이 아님
  check("uploads에 원본 파일 컬럼 없음", !cols.some((c) => c.table_name === "uploads" && /content|file|raw|body/.test(c.column_name as string) && !/_hash$/.test(c.column_name as string)));

  const before = await counts();

  // ── 제약 조건 테스트 (ROLLBACK 예정) ──
  await client.query("BEGIN");
  const { rows: [a] } = await client.query("INSERT INTO users (kakao_id, nickname) VALUES ($1, $2) RETURNING id", [-900001, "테스트A"]);
  const { rows: [b] } = await client.query("INSERT INTO users (kakao_id, nickname) VALUES ($1, $2) RETURNING id", [-900002, "테스트B"]);
  const injection = "'; DROP TABLE users; --";
  const { rows: [team] } = await client.query("INSERT INTO teams (name, created_by) VALUES ($1, $2) RETURNING id, name", [injection, a.id]);
  check("파라미터 바인딩(주입 문자열이 값으로 저장)", team.name === injection);
  const { rows: [team2] } = await client.query("INSERT INTO teams (name) VALUES ($1) RETURNING id", ["테스트 팀2"]);
  await client.query("INSERT INTO team_members (team_id, user_id, role) VALUES ($1, $2, 'leader'), ($1, $3, 'member')", [team.id, a.id, b.id]);

  await expectError("팀 기간 역전 거부", "23514", "INSERT INTO teams (name, start_date, end_date) VALUES ('x', '2026-12-10', '2026-12-01')", []);
  await expectError("역할 값 제한", "23514", "UPDATE team_members SET role = 'owner' WHERE team_id = $1 AND user_id = $2", [team.id, a.id]);
  await expectError("알림 금지 시간 한쪽만 거부", "23514", "INSERT INTO kakao_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, quiet_from_hour) VALUES ($1, 'x', 'y', now(), 23)", [a.id]);
  await expectError("알림 금지 시각 24 거부", "23514", "INSERT INTO kakao_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, quiet_from_hour, quiet_to_hour) VALUES ($1, 'x', 'y', now(), 24, 9)", [a.id]);

  const { rows: [m] } = await client.query(
    "INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES ($1, now(), '하늘', '안녕', 'k1') RETURNING id",
    [team.id],
  );
  await expectError("같은 팀 같은 dedupe_key 거부", "23505", "INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES ($1, now(), '하늘', '안녕', 'k1')", [team.id]);
  await client.query("INSERT INTO chat_messages (team_id, sent_at, sender_name, content, dedupe_key) VALUES ($1, now(), '하늘', '안녕', 'k1')", [team2.id]);
  check("다른 팀은 같은 dedupe_key 허용", true);

  await expectError("근거 메시지 없는 추출 후보 거부", "23514", "INSERT INTO extractions (team_id, kind, content, evidence_message_ids) VALUES ($1, 'task', '{}', '{}')", [team.id]);
  await expectError("추출 종류 제한", "23514", "INSERT INTO extractions (team_id, kind, content, evidence_message_ids) VALUES ($1, 'score', '{}', ARRAY[$2::uuid])", [team.id, m.id]);
  await expectError("결정 시각 없이 승인 거부", "23514", "INSERT INTO extractions (team_id, kind, content, evidence_message_ids, status) VALUES ($1, 'task', '{}', ARRAY[$2::uuid], 'approved')", [team.id, m.id]);
  await client.query("INSERT INTO extractions (team_id, kind, content, evidence_message_ids) VALUES ($1, 'task', '{\"title\":\"x\"}', ARRAY[$2::uuid])", [team.id, m.id]);
  check("근거 있는 대기 후보 저장", true);

  await expectError("자기 자신에게 편지 거부", "23514", "INSERT INTO letters (team_id, sender_user_id, recipient_user_id, original_enc) VALUES ($1, $2, $2, 'enc')", [team.id, a.id]);
  await expectError("순화본 없이 보냄 상태 거부", "23514", "INSERT INTO letters (team_id, sender_user_id, recipient_user_id, original_enc, status, sent_at) VALUES ($1, $2, $3, 'enc', 'sent', now())", [team.id, a.id, b.id]);
  const { rows: [letter] } = await client.query(
    "INSERT INTO letters (team_id, sender_user_id, recipient_user_id, original_enc) VALUES ($1, $2, $3, 'enc') RETURNING anonymous, status",
    [team.id, a.id, b.id],
  );
  check("편지 기본값: 익명·초안", letter.anonymous === true && letter.status === "draft");

  await expectError("링크는 앱 내부 경로만", "23514", "INSERT INTO nudges (team_id, recipient_user_id, kind, topic, link_path) VALUES ($1, $2, 'opinion_request', 't', 'https://evil.example')", [team.id, b.id]);

  await client.query("INSERT INTO notification_log (user_id, channel, kind, target_id, result) VALUES ($1, 'kakao_memo', 'letter', $2, 'sent')", [b.id, m.id]);
  await expectError("같은 알림 두 번 '보냄' 거부", "23505", "INSERT INTO notification_log (user_id, channel, kind, target_id, result) VALUES ($1, 'kakao_memo', 'letter', $2, 'sent')", [b.id, m.id]);
  await client.query("INSERT INTO notification_log (user_id, channel, kind, target_id, result) VALUES ($1, 'kakao_memo', 'letter', $2, 'skipped')", [b.id, m.id]);
  check("건너뜀 기록은 여러 번 허용", true);

  // 바뀐 결정 확인(decision_acks): 같은 사람이 두 번 못 누름, 팀원이 아니면 저장 안 됨, 팀에서 나가면 함께 지워짐
  const { rows: [dc] } = await client.query("INSERT INTO decisions (team_id, content, kind) VALUES ($1, '바뀐 결정', 'decided') RETURNING id", [team.id]);
  await client.query("INSERT INTO decision_acks (decision_id, team_id, user_id) VALUES ($1, $2, $3)", [dc.id, team.id, b.id]);
  await expectError("결정 확인은 한 사람당 한 번", "23505", "INSERT INTO decision_acks (decision_id, team_id, user_id) VALUES ($1, $2, $3)", [dc.id, team.id, b.id]);
  await expectError("팀원이 아니면 결정 확인 저장 안 됨", "23503", "INSERT INTO decision_acks (decision_id, team_id, user_id) VALUES ($1, $2, $3)", [dc.id, team2.id, a.id]);
  const ackCols = cols.filter((c) => c.table_name === "decision_acks").map((c) => c.column_name as string).sort();
  check("decision_acks 열은 결정·팀·사용자·시각만", JSON.stringify(ackCols) === JSON.stringify(["acked_at", "decision_id", "team_id", "user_id"]), ackCols.join(","));
  await client.query("DELETE FROM team_members WHERE team_id = $1 AND user_id = $2", [team.id, b.id]);
  const { rows: [ak] } = await client.query("SELECT count(*)::int AS n FROM decision_acks WHERE decision_id = $1", [dc.id]);
  check("팀에서 나가면 결정 확인도 삭제", ak.n === 0);
  // 결과물 제출(task_submissions, P9-DB): 다시 내면 쌓임, 링크·늦은 분 값 제한, 다른 팀 업무에는 못 냄, 제출자 탈퇴해도 이력은 남음
  const { rows: [tk] } = await client.query("INSERT INTO tasks (team_id, title, requirements, description) VALUES ($1, '제출 테스트', '표 2개 이상', '설명') RETURNING id, requirements", [team.id]);
  check("업무 수행 조건·설명 저장", tk.requirements === "표 2개 이상");
  await client.query("INSERT INTO task_submissions (team_id, task_id, submitted_by, url) VALUES ($1, $2, $3, 'https://example.com/v1')", [team.id, tk.id, a.id]);
  await client.query("INSERT INTO task_submissions (team_id, task_id, submitted_by, url, late_minutes) VALUES ($1, $2, $3, 'https://example.com/v2', 30)", [team.id, tk.id, a.id]);
  const { rows: subs } = await client.query("SELECT late_minutes, submitted_at IS NOT NULL AS has_time FROM task_submissions WHERE task_id = $1 ORDER BY late_minutes", [tk.id]);
  check("다시 제출하면 이력으로 쌓임(기본 늦은 분 0, 서버 시각)", subs.length === 2 && subs[0].late_minutes === 0 && subs.every((s) => s.has_time));
  await expectError("제출 링크는 http(s)만", "23514", "INSERT INTO task_submissions (team_id, task_id, url) VALUES ($1, $2, 'javascript:alert(1)')", [team.id, tk.id]);
  await expectError("늦은 분 음수 거부", "23514", "INSERT INTO task_submissions (team_id, task_id, url, late_minutes) VALUES ($1, $2, 'https://example.com', -1)", [team.id, tk.id]);
  await expectError("다른 팀 업무에는 제출 안 됨", "23503", "INSERT INTO task_submissions (team_id, task_id, url) VALUES ($1, $2, 'https://example.com')", [team2.id, tk.id]);

  // 삭제 연쇄(이 트랜잭션에서 만든 테스트 행만 지움)
  await client.query("DELETE FROM users WHERE id = $1", [a.id]);
  const { rows: [sb] } = await client.query("SELECT count(*)::int AS n, count(submitted_by)::int AS who FROM task_submissions WHERE task_id = $1", [tk.id]);
  check("제출자 탈퇴 시 제출 이력은 남고 제출자만 비움", sb.n === 2 && sb.who === 0);
  const { rows: [l] } = await client.query("SELECT count(*)::int AS n FROM letters WHERE team_id = $1", [team.id]);
  check("보낸 사람 탈퇴 시 편지(원문)도 삭제", l.n === 0);
  await client.query("DELETE FROM teams WHERE id = $1", [team.id]);
  const { rows: [left] } = await client.query(
    "SELECT (SELECT count(*) FROM team_members WHERE team_id = $1) + (SELECT count(*) FROM chat_messages WHERE team_id = $1) + (SELECT count(*) FROM extractions WHERE team_id = $1) + (SELECT count(*) FROM task_submissions WHERE team_id = $1) AS n",
    [team.id],
  );
  check("팀 삭제 시 구성원·메시지·후보·제출도 삭제",Number(left.n) === 0);

  await client.query("ROLLBACK");

  const after = await counts();
  const changed = EXPECTED_TABLES.filter((t) => before[t] !== after[t]);
  check("테스트 후 데이터 그대로(ROLLBACK)", changed.length === 0, changed.length ? changed.join(", ") : `행 수 변화 없음`);
  const { rows: still } = await client.query("SELECT to_regclass('public.users') IS NOT NULL AS ok");
  check("users 테이블 그대로 있음", still[0].ok === true);
} catch (e) {
  await client.query("ROLLBACK").catch(() => {});
  check("예상하지 못한 오류", false, safeError(e, url));
} finally {
  client.release();
  await pool.end();
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);

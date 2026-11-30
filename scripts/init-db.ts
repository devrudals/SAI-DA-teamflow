// db/schema.sql을 Neon에 적용한다. 여러 번 실행해도 안전(IF NOT EXISTS), 지우는 문장은 거부한다.
// 사용법: npm run db:init
import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { EXPECTED_TABLES, databaseUrl, safeError, splitStatements } from "./db-common.ts";

const url = databaseUrl();
const sql = neon(url);
const statements = splitStatements(readFileSync("db/schema.sql", "utf8"));

// 예외 1: 열의 NOT NULL만 푸는 문장(ALTER COLUMN x DROP NOT NULL)은 데이터를 지우지 않으므로 허용한다.
// 예외 2(CLAUDE.md, 리디자인 R3/P3 사용자 허락): nudges 종류 CHECK 제약 교체 1건만. 같은 트랜잭션에서 바로 ADD CONSTRAINT로 다시 만든다.
const ALLOWED_DROP = /^ALTER\s+TABLE\s+nudges\s+DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+nudges_kind_check;?$/i;
const destructive = statements.filter((s) => !ALLOWED_DROP.test(s.trim()) && /\b(DROP|TRUNCATE|DELETE\s+FROM)\b/i.test(s.replace(/ALTER\s+COLUMN\s+\w+\s+DROP\s+NOT\s+NULL/gi, "")));
if (statements.filter((s) => ALLOWED_DROP.test(s.trim())).length > 1) {
  console.error("nudges 제약 교체는 1건만 허용돼요.");
  process.exit(1);
}
if (destructive.length) {
  console.error(`지우는 문장이 ${destructive.length}개 있어 실행하지 않아요. schema.sql을 확인해 주세요.`);
  process.exit(1);
}

try {
  const [info] = await sql`SELECT current_setting('server_version_num')::int / 10000 AS major`;
  console.log(`연결 성공 (PostgreSQL ${info.major})`);

  const before = new Set((await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`).map((r) => r.table_name as string));
  await sql.transaction(statements.map((s) => sql.query(s)));
  const after = (await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`).map((r) => r.table_name as string);

  console.log(`문장 ${statements.length}개 실행(한 트랜잭션)`);
  for (const t of EXPECTED_TABLES) console.log(`${after.includes(t) ? "true " : "false"}  ${t}${after.includes(t) && !before.has(t) ? " (새로 만듦)" : after.includes(t) ? " (이미 있음, 그대로 둠)" : ""}`);
  const missing = EXPECTED_TABLES.filter((t) => !after.includes(t));
  process.exit(missing.length ? 1 : 0);
} catch (e) {
  console.error("DB 초기화 실패:", safeError(e, url));
  process.exit(1);
}

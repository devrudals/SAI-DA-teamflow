// DB 표 백업: data/private/backup/<시각>/<표>.json 으로 저장하고 행 수만 출력한다(내용은 출력하지 않음, git 제외 폴더).
// 사용법: node scripts/backup-db.ts  → 마지막 줄에 백업 폴더 경로
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";

const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const TABLES = ["users", "teams", "team_members", "uploads", "chat_messages", "extractions", "tasks", "decisions", "proposals", "notices", "nudges", "segment_docs", "letters", "agent_traces"];
const dir = `data/private/backup/${new Date().toISOString().replace(/[:.]/g, "-")}`;
mkdirSync(dir, { recursive: true });
const counts: Record<string, number> = {};
for (const t of TABLES) {
  // 표 이름은 위 고정 목록에서만 온다
  const rows = t === "segment_docs"
    ? await sql.query(`SELECT id, team_id, message_ids, first_at, last_at, summary, embedding_text, embedding_model, embedding_hash, created_at FROM segment_docs`)
    : await sql.query(`SELECT * FROM ${t}`);
  writeFileSync(`${dir}/${t}.json`, JSON.stringify(rows));
  counts[t] = rows.length;
}
// 검증: 쓴 파일을 다시 읽어 행 수가 같은지
for (const t of TABLES) {
  const back = JSON.parse(readFileSync(`${dir}/${t}.json`, "utf8")) as unknown[];
  if (back.length !== counts[t]) { console.error(`백업 검증 실패: ${t}`); process.exit(1); }
}
writeFileSync(`${dir}/_counts.json`, JSON.stringify(counts));
console.log(JSON.stringify(counts));
console.log(dir);

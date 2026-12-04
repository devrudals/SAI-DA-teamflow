// DB 스크립트 공용: .env.local에서 DATABASE_URL만 읽고, 오류 메시지에서 연결 정보를 지운다.
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export function databaseUrl(): string {
  if (!existsSync(".env.local")) throw new Error(".env.local이 없어요.");
  const url = parseEnv(readFileSync(".env.local", "utf8")).DATABASE_URL?.trim();
  if (!url) throw new Error("DATABASE_URL이 설정되지 않았어요.");
  return url;
}

// 오류에서 연결 문자열·호스트·사용자 이름이 나오지 않게 가린다.
export function safeError(e: unknown, url?: string): string {
  const err = e as { code?: string; message?: string };
  let msg = String(err?.message ?? e);
  msg = msg.replace(/postgres(ql)?:\/\/\S+/gi, "<연결 문자열>");
  if (url) {
    try {
      const u = new URL(url);
      for (const part of [u.hostname, u.username, decodeURIComponent(u.password)]) if (part) msg = msg.split(part).join("<가림>");
    } catch {
      // 무시
    }
  }
  return `${err?.code ? `[${err.code}] ` : ""}${msg}`;
}

// schema.sql을 문장 단위로 나눈다(주석 줄 제거 후 ";\n" 기준). 함수·DO 블록은 쓰지 않는 전제.
export function splitStatements(sqlText: string): string[] {
  return sqlText
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export const EXPECTED_TABLES = [
  "users", "kakao_tokens", "teams", "team_members", "uploads", "chat_messages", "extractions",
  "tasks", "decisions", "proposals", "letters", "notices", "nudges", "notification_log", "agent_traces", "segment_docs",
  "upload_batches", "topics", "topic_notes", "clarifications", "change_log", "decision_acks", "ai_runs", "task_submissions",
];

// 읽음 기록으로 보이는 컬럼 이름(어느 테이블에도 있으면 안 됨)
export const READ_COLUMN_PATTERN = /(^|_)(read|seen|opened|viewed)(_|$)|읽음/i;
// 사용자가 허락한 예외(읽음 기록이 아님): 본인 브리핑·바뀐 곳 강조에만 쓰는 마지막 방문 시각(다른 사람에게 보이지 않음)
export const READ_COLUMN_ALLOWED = new Set(["team_members.last_seen_at"]);

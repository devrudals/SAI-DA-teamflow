import "server-only";
import { db } from "@/lib/db";

// 정리 항목(주제·논의·업무·결정·확인 필요)의 열 바꾸기와 바뀐 기록 쓰기. 바꿀 수 있는 열만 허락한다(동적 SQL이지만 열 이름은 이 목록에서만).
export type Entity = "topic" | "topic_note" | "task" | "decision" | "clarification";
export const TABLE: Record<Entity, string> = { topic: "topics", topic_note: "topic_notes", task: "tasks", decision: "decisions", clarification: "clarifications" };

const COLUMNS: Record<Entity, Record<string, string>> = {
  topic: { title: "text", reverted_at: "timestamptz", merged_into: "uuid", edited_by: "uuid", edited_at: "timestamptz" },
  topic_note: { content: "text", topic_id: "uuid", reverted_at: "timestamptz", edited_by: "uuid", edited_at: "timestamptz" },
  task: {
    title: "text", assignee_user_id: "uuid", assignee_alias: "text", assigned_by: "uuid", assigned_via: "text", due: "date", due_computed: "boolean", status: "text",
    done_evidence_message_ids: "uuid[]", topic_id: "uuid", reverted_at: "timestamptz", edited_by: "uuid", edited_at: "timestamptz",
    requirements: "text", evidence_message_ids: "uuid[]",
  },
  decision: { content: "text", kind: "text", topic_id: "uuid", supersedes_id: "uuid", reverted_at: "timestamptz", edited_by: "uuid", edited_at: "timestamptz" },
  clarification: { status: "text", answer: "jsonb", answered_by: "uuid", answered_at: "timestamptz" },
};

type Sql = ReturnType<typeof db>;
export type Row = Record<string, unknown>;

// 바꿀 열만 골라 UPDATE 문 하나를 만든다(트랜잭션 배열에 넣을 수 있는 쿼리 객체)
export function setRow(sql: Sql, entity: Entity, id: string, set: Row) {
  const cols = Object.keys(set).filter((k) => k in COLUMNS[entity]);
  if (!cols.length) return null;
  const parts = cols.map((c, i) => `${c} = $${i + 2}::${COLUMNS[entity][c]}`);
  if (entity === "task") parts.push("updated_at = now()");
  const values = cols.map((c) => (COLUMNS[entity][c] === "jsonb" && set[c] !== null ? JSON.stringify(set[c]) : set[c]));
  return sql.query(`UPDATE ${TABLE[entity]} SET ${parts.join(", ")} WHERE id = $1`, [id, ...values]);
}

// 지금 값(되돌리기 기록의 '바꾸기 전'에 씀)
export async function currentValues(entity: Entity, id: string, keys: string[]): Promise<Row | null> {
  const cols = keys.filter((k) => k in COLUMNS[entity]);
  const rows = await db().query(`SELECT team_id${cols.length ? ", " + cols.join(", ") : ""} FROM ${TABLE[entity]} WHERE id = $1`, [id]);
  if (!rows.length) return null;
  const r = rows[0] as Row;
  // date 열은 드라이버가 '서버 시간대의 자정'으로 읽는다(서울 시간대에서 toISOString을 쓰면 하루 앞당겨짐) → 그 시간대의 달력 날짜로
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  for (const k of cols) if (r[k] instanceof Date) r[k] = COLUMNS[entity][k] === "date" ? ymd(r[k] as Date) : (r[k] as Date).toISOString();
  return r;
}

export type LogInput = { teamId: string; entity: Entity | "upload"; entityId: string; action: string; before: Row | null; after: Row | null; actor: string | null; uploadId: string | null; runId?: string | null };

export function insertLogs(sql: Sql, logs: LogInput[]) {
  if (!logs.length) return null;
  return sql`
    INSERT INTO change_log (team_id, entity, entity_id, action, before, after, actor_user_id, upload_id, run_id)
    SELECT t, e, i, a, b::jsonb, f::jsonb, u, up, r
    FROM unnest(${logs.map((l) => l.teamId)}::uuid[], ${logs.map((l) => l.entity)}::text[], ${logs.map((l) => l.entityId)}::uuid[],
                ${logs.map((l) => l.action)}::text[], ${logs.map((l) => (l.before ? JSON.stringify(l.before) : null))}::text[],
                ${logs.map((l) => (l.after ? JSON.stringify(l.after) : null))}::text[], ${logs.map((l) => l.actor)}::uuid[], ${logs.map((l) => l.uploadId)}::uuid[], ${logs.map((l) => l.runId ?? null)}::uuid[])
      AS x(t, e, i, a, b, f, u, up, r)`;
}

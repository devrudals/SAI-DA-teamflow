import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { getDatabaseUrl } from "./env";

// Neon PostgreSQL 연결(HTTP, 요청마다 한 번 쓰는 쿼리용).
// SQL은 항상 파라미터 바인딩만 쓴다:
//   - 태그 템플릿: await db()`SELECT * FROM tasks WHERE team_id = ${teamId}`  (값은 자동으로 $1 바인딩)
//   - 문자열 쿼리: await db().query("SELECT * FROM tasks WHERE team_id = $1", [teamId])
// 사용자 입력을 문자열로 이어 붙이거나 db().unsafe()에 넣지 않는다.

let client: NeonQueryFunction<false, false> | null = null;

export function db(): NeonQueryFunction<false, false> {
  client ??= neon(getDatabaseUrl());
  return client;
}

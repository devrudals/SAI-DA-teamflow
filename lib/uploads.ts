import "server-only";
import { randomUUID } from "node:crypto";
import { ApiError } from "@/lib/api/response";
import { db } from "@/lib/db";
import { MAX_RECORDS, parseKakaoExport, type ParseFailure, type ParseResult } from "@/lib/parser/kakao";
import { UPLOAD_EXTENSIONS } from "@/schemas/api";

// 업로드 저장: 원본 파일은 저장하지 않고 파싱 결과(메시지)만 저장한다.
// 팀별 dedupe_key가 이미 있으면 건너뛰고 새 메시지만 넣는다(ON CONFLICT DO NOTHING).
// 사람이 이미 연결해 둔 이름(team_members.aliases)만 팀원으로 이어 붙이고, 나머지는 미연결(null)로 둔다.

export type UploadCounts = {
  uploadId: string;
  format: string;
  totalLines: number;
  newMessages: number;
  duplicates: number;
  parseFailures: number;
};

export async function saveUpload(teamId: string, userId: string, parsed: ParseResult): Promise<UploadCounts> {
  const sql = db();
  const uploadId = randomUUID();
  const m = parsed.messages;
  const [, [counts]] = await sql.transaction([
    sql`INSERT INTO uploads (id, team_id, uploaded_by, format, total_lines, parse_failures)
        VALUES (${uploadId}, ${teamId}, ${userId}, ${parsed.format}, ${parsed.totalLines}, ${parsed.failures.length})`,
    sql`WITH src AS (
          SELECT * FROM unnest(${m.map((x) => x.sentAt)}::timestamptz[], ${m.map((x) => x.senderName)}::text[],
                               ${m.map((x) => x.content)}::text[], ${m.map((x) => x.isSystem)}::boolean[],
                               ${m.map((x) => x.dedupeKey)}::text[])
            AS s(sent_at, sender_name, content, is_system, dedupe_key)
        ), ins AS (
          INSERT INTO chat_messages (team_id, upload_id, sent_at, sender_name, member_user_id, content, is_system, dedupe_key)
          SELECT ${teamId}, ${uploadId}, s.sent_at, s.sender_name,
                 (SELECT tm.user_id FROM team_members tm WHERE tm.team_id = ${teamId} AND s.sender_name = ANY(tm.aliases) LIMIT 1),
                 s.content, s.is_system, s.dedupe_key
          FROM src s
          ON CONFLICT (team_id, dedupe_key) DO NOTHING
          RETURNING 1
        )
        UPDATE uploads SET new_messages = (SELECT count(*) FROM ins), duplicates = ${m.length} - (SELECT count(*) FROM ins)
        WHERE id = ${uploadId}
        RETURNING new_messages, duplicates`,
  ]);
  return {
    uploadId,
    format: parsed.format,
    totalLines: parsed.totalLines,
    newMessages: counts.new_messages as number,
    duplicates: counts.duplicates as number,
    parseFailures: parsed.failures.length,
  };
}

// 팀 대화에 나온 이름과 연결 상태. 연결은 사람이 정한 aliases만 따른다(추측하지 않음).
export async function chatNamesForTeam(teamId: string): Promise<{ name: string; memberId: string | null; messages: number }[]> {
  const rows = await db()`
    SELECT m.sender_name AS name, count(*)::int AS messages,
           (SELECT tm.user_id FROM team_members tm WHERE tm.team_id = ${teamId} AND m.sender_name = ANY(tm.aliases) LIMIT 1) AS member_id
    FROM chat_messages m
    WHERE m.team_id = ${teamId} AND NOT m.is_system
    GROUP BY m.sender_name
    ORDER BY m.sender_name`;
  return rows.map((r) => ({ name: r.name as string, memberId: (r.member_id as string | null) ?? null, messages: r.messages as number }));
}

// 업로드가 속한 팀(없으면 null)
export async function uploadTeam(uploadId: string): Promise<string | null> {
  const rows = await db()`SELECT team_id FROM uploads WHERE id = ${uploadId}`;
  return rows.length ? (rows[0].team_id as string) : null;
}

// 팀원 전원이 대화 분석에 동의했는지
export async function analysisConsent(teamId: string): Promise<{ total: number; consented: number; allConsented: boolean }> {
  const [r] = await db()`
    SELECT count(*)::int AS total, count(consented_at)::int AS consented FROM team_members WHERE team_id = ${teamId}`;
  return { total: r.total as number, consented: r.consented as number, allConsented: (r.total as number) > 0 && r.total === r.consented };
}

// 업로드 파일 검사 → 파싱 → 저장(업로드 API와 사이다 챗 첨부가 함께 쓴다).
// 상한: Vercel 함수 요청 본문 한도(4.5MB)보다 작게 4MB, 레코드 2만 개. 실패는 ApiError로 이유를 알려 준다.
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_FAILURE_DETAILS = 20;

export type UploadOutcome =
  | { saved: true; counts: UploadCounts; failures: ParseFailure[] }
  | { saved: false; reason: string; format: string; totalLines: number; parseFailures: number; failures: ParseFailure[] };

export async function handleUploadFile(teamId: string, userId: string, file: FormDataEntryValue | null): Promise<UploadOutcome> {
  if (!(file instanceof File)) throw new ApiError(400, "올릴 파일(file)이 없어요.");
  const lower = file.name.toLowerCase();
  if (!UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new ApiError(415, "지원하지 않는 형식이에요. 카카오톡 '대화 내보내기'로 만든 TXT·MD·CSV 파일을 올려 주세요.");
  }
  if (file.size === 0) throw new ApiError(400, "빈 파일이에요.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new ApiError(400, "UTF-8 텍스트 파일이 아니에요. 카카오톡에서 내보낸 파일을 그대로 올려 주세요.");
  }
  const parsed = parseKakaoExport(text);
  const failures = parsed.failures.slice(0, MAX_FAILURE_DETAILS); // 줄 번호·이유만(내용 없음)
  if (parsed.totalLines > MAX_RECORDS) throw new ApiError(413, `한 번에 ${MAX_RECORDS.toLocaleString()}행까지 올릴 수 있어요. 기간을 나눠 내보내 주세요.`);
  const notSaved = (reason: string): UploadOutcome => ({ saved: false, reason, format: parsed.format, totalLines: parsed.totalLines, parseFailures: parsed.failures.length, failures });
  if (parsed.format === "unknown") return notSaved("아직 확인되지 않은 내보내기 형식이라 저장하지 않았어요. 지금은 카카오톡 Mac(CSV) 형식만 확인됐어요.");
  if (parsed.messages.length === 0) return notSaved("저장할 메시지가 없어요. 내보낸 파일이 맞는지 확인해 주세요.");
  return { saved: true, counts: await saveUpload(teamId, userId, parsed), failures };
}

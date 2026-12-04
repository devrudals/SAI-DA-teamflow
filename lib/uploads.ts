import "server-only";
import { randomUUID } from "node:crypto";
import { ApiError } from "@/lib/api/response";
import { db } from "@/lib/db";
import { MAX_RECORDS, parseKakaoExport, type ParseFailure, type ParseResult } from "@/lib/parser/kakao";
import { maskSensitive } from "@/lib/privacy/mask";
import { getDedupeKey } from "@/lib/env";
import { UPLOAD_EXTENSIONS } from "@/schemas/api";

// 업로드 저장: 원본 파일은 저장하지 않고 파싱 결과(메시지)만 저장한다.
// 리디자인 v2 P3: 메시지 본문은 민감 정보를 가린 글로 저장한다(원문은 저장하지 않음). 중복 키는 원문의 HMAC(파서에서 만듦).
// 팀별 dedupe_key가 이미 있으면 건너뛰고 새 메시지만 넣는다(ON CONFLICT DO NOTHING).
// 사람이 이미 연결해 둔 이름(team_members.aliases)만 팀원으로 이어 붙이고, 나머지는 미연결(null)로 둔다.

export type UploadCounts = {
  uploadId: string;
  format: string;
  totalLines: number;
  newMessages: number;
  duplicates: number;
  parseFailures: number;
  masked: number; // 가린 정보 수(새로 저장한 메시지 기준이 아니라 파일 전체 기준)
};

export async function saveUpload(teamId: string, userId: string, parsed: ParseResult): Promise<UploadCounts> {
  const sql = db();
  const uploadId = randomUUID();
  const m = parsed.messages;
  const masked = m.map((x) => maskSensitive(x.content));
  const maskedTotal = masked.reduce((n, r) => n + r.count, 0);
  const [, [counts]] = await sql.transaction([
    sql`INSERT INTO uploads (id, team_id, uploaded_by, format, total_lines, parse_failures, file_hash, masked_count)
        VALUES (${uploadId}, ${teamId}, ${userId}, ${parsed.format}, ${parsed.totalLines}, ${parsed.failures.length}, ${parsed.fileHash}, ${maskedTotal})`,
    sql`WITH src AS (
          SELECT * FROM unnest(${m.map((x) => x.sentAt)}::timestamptz[], ${m.map((x) => x.senderName)}::text[],
                               ${masked.map((x) => x.text)}::text[], ${m.map((x) => x.isSystem)}::boolean[],
                               ${m.map((x) => x.dedupeKey)}::text[], ${masked.map((x) => x.count)}::smallint[])
            AS s(sent_at, sender_name, content, is_system, dedupe_key, masked_count)
        ), ins AS (
          INSERT INTO chat_messages (team_id, upload_id, sent_at, sender_name, member_user_id, content, is_system, dedupe_key, masked_count)
          SELECT ${teamId}, ${uploadId}, s.sent_at, s.sender_name,
                 (SELECT tm.user_id FROM team_members tm WHERE tm.team_id = ${teamId} AND s.sender_name <> '' AND s.sender_name = ANY(tm.aliases) LIMIT 1),
                 s.content, s.is_system, s.dedupe_key, s.masked_count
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
    masked: maskedTotal,
  };
}

// 같은 파일을 이미 건넸는지(파일 전체 HMAC). 되돌린 업로드여도 알려 준다.
export async function findSameFile(teamId: string, fileHash: string): Promise<{ uploadId: string; reverted: boolean; at: string } | null> {
  const [r] = await db()`SELECT id, reverted_at, created_at FROM uploads WHERE team_id = ${teamId} AND file_hash = ${fileHash} ORDER BY created_at DESC LIMIT 1`;
  return r ? { uploadId: r.id as string, reverted: !!r.reverted_at, at: new Date(r.created_at as string).toISOString() } : null;
}

// 팀 대화에 나온 이름과 연결 상태. 연결은 사람이 정한 aliases만 따른다(추측하지 않음).
export async function chatNamesForTeam(teamId: string): Promise<{ name: string; memberId: string | null; messages: number }[]> {
  const rows = await db()`
    SELECT m.sender_name AS name, count(*)::int AS messages,
           (SELECT tm.user_id FROM team_members tm WHERE tm.team_id = ${teamId} AND m.sender_name = ANY(tm.aliases) LIMIT 1) AS member_id
    FROM chat_messages m
    WHERE m.team_id = ${teamId} AND NOT m.is_system AND m.sender_name <> ''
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
  | { saved: false; duplicateFile: { uploadId: string; reverted: boolean; at: string }; reason: string; format: string; totalLines: number; parseFailures: number; failures: ParseFailure[] }
  | { saved: false; reason: string; format: string; totalLines: number; parseFailures: number; failures: ParseFailure[] };

export async function handleUploadFile(teamId: string, userId: string, file: FormDataEntryValue | null): Promise<UploadOutcome> {
  if (!(file instanceof File)) throw new ApiError(400, "올릴 파일(file)이 없어요.");
  const lower = file.name.toLowerCase();
  if (!UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new ApiError(415, "지원하지 않는 형식이에요. 카카오톡 Mac에서 내보낸 CSV나 회의록·문서(TXT·MD)를 올려 주세요.");
  }
  if (file.size === 0) throw new ApiError(400, "빈 파일이에요.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new ApiError(400, "UTF-8 텍스트 파일이 아니에요. 카카오톡에서 내보낸 파일을 그대로 올려 주세요.");
  }
  const parsed = parseKakaoExport(text, { hmacKey: getDedupeKey(), filename: file.name });
  const failures = parsed.failures.slice(0, MAX_FAILURE_DETAILS); // 줄 번호·이유만(내용 없음)
  if (parsed.totalLines > MAX_RECORDS) throw new ApiError(413, `한 번에 ${MAX_RECORDS.toLocaleString()}행까지 올릴 수 있어요. 기간을 나눠 내보내 주세요.`);
  const notSaved = (reason: string): UploadOutcome => ({ saved: false, reason, format: parsed.format, totalLines: parsed.totalLines, parseFailures: parsed.failures.length, failures });
  if (parsed.format === "kakao_txt") return notSaved("휴대폰·윈도우 카카오톡 TXT는 표본으로 형식을 확인한 뒤 지원할 예정이에요. 지금은 Mac에서 내보낸 CSV나 회의록·문서(TXT·MD)를 올려 주세요.");
  if (parsed.format === "unknown") return notSaved("어떤 형식인지 알 수 없어 저장하지 않았어요. 카카오톡 Mac(CSV)이나 회의록·문서(TXT·MD)를 올려 주세요.");
  if (parsed.messages.length === 0) return notSaved("저장할 메시지가 없어요. 내보낸 파일이 맞는지 확인해 주세요.");
  const same = await findSameFile(teamId, parsed.fileHash);
  if (same) {
    return { ...notSaved(same.reverted ? "이미 건넨 파일이고, 정리 결과를 되돌렸어요. 같은 내용을 다시 정리하면 같은 결과가 나와서 다시 정리하지 않아요." : "이미 건넨 파일이에요. 새로 정리할 내용이 없어요."), duplicateFile: same } as UploadOutcome;
  }
  return { saved: true, counts: await saveUpload(teamId, userId, parsed), failures };
}

// 대화 속 이름 ↔ 팀원 연결(사람이 고른 것만). 그 이름이 담당자로 나온 업무(assignee_alias)도 그 팀원으로 채우고,
// '담당자 확인 필요' 질문은 답한 것으로 닫는다. 바뀐 업무는 change_log에 고친 사람으로 남아 되돌릴 수 있다.
export async function linkChatNames(teamId: string, mappings: { chatName: string; memberId: string | null }[], actorId: string) {
  const names = mappings.map((m) => m.chatName);
  if (new Set(names).size !== names.length) throw new ApiError(400, "같은 이름이 두 번 들어 있어요.");
  const memberIds = [...new Set(mappings.map((m) => m.memberId).filter((x): x is string => !!x))];
  const sql = db();
  if (memberIds.length) {
    const found = await sql`SELECT user_id FROM team_members WHERE team_id = ${teamId} AND user_id = ANY(${memberIds})`;
    if (found.length !== memberIds.length) throw new ApiError(400, "이 팀의 구성원이 아닌 사람에게는 연결할 수 없어요.");
  }
  await sql.transaction(
    mappings.flatMap((m) => [
      sql`UPDATE team_members SET aliases = array_remove(aliases, ${m.chatName}) WHERE team_id = ${teamId}`,
      ...(m.memberId ? [sql`UPDATE team_members SET aliases = array_append(aliases, ${m.chatName}) WHERE team_id = ${teamId} AND user_id = ${m.memberId}`] : []),
      sql`UPDATE chat_messages SET member_user_id = ${m.memberId} WHERE team_id = ${teamId} AND sender_name = ${m.chatName}`,
    ]),
  );
  let filled = 0;
  for (const m of mappings.filter((x) => x.memberId)) {
    const ts = await sql`SELECT id, status FROM tasks WHERE team_id = ${teamId} AND reverted_at IS NULL AND assignee_user_id IS NULL AND assignee_alias = ${m.chatName}`;
    if (!ts.length) continue;
    const now = new Date().toISOString();
    const q: unknown[] = [];
    for (const t of ts) {
      const status = t.status === "needs_check" ? "planned" : (t.status as string);
      q.push(sql`UPDATE tasks SET assignee_user_id = ${m.memberId}, assigned_by = ${actorId}, assigned_via = ${m.memberId === actorId ? "self" : "answer"}, status = ${status}, edited_by = ${actorId}, edited_at = ${now}, updated_at = now() WHERE id = ${t.id}`);
      q.push(sql`INSERT INTO change_log (team_id, entity, entity_id, action, before, after, actor_user_id)
        VALUES (${teamId}, 'task', ${t.id}, 'update', ${JSON.stringify({ assignee_user_id: null, status: t.status })}, ${JSON.stringify({ assignee_user_id: m.memberId, status })}, ${actorId})`);
      q.push(sql`UPDATE clarifications SET status = 'answered', answer = ${JSON.stringify({ assigneeUserId: m.memberId, via: "name_link" })}, answered_by = ${actorId}, answered_at = now()
        WHERE task_id = ${t.id} AND field = 'assignee' AND status = 'open'`);
      filled++;
    }
    await sql.transaction(q as never);
  }
  return { chatNames: await chatNamesForTeam(teamId), filled };
}

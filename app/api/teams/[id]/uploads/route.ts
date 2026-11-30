import type { NextRequest } from "next/server";
import { ApiError, fail, handle, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { analysisConsent, chatNamesForTeam, handleUploadFile, MAX_UPLOAD_BYTES } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/teams/[id]/uploads — 카톡 '대화 내보내기' 파일 올리기(multipart/form-data, 필드 이름 file). 팀원 누구나.
// 원본 파일은 저장하지 않고 파싱 결과만(민감 정보를 가린 글로) 저장한다. 같은 파일이면 409(새 업로드 없음). 팀원 전원이 분석에 동의하지 않았어도 저장은 하고, 분석(8단계)만 막는다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/uploads">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  if (!req.headers.get("content-type")?.includes("multipart/form-data")) throw new ApiError(415, "파일은 multipart/form-data로 보내 주세요.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");
  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    throw new ApiError(400, "업로드 요청을 읽지 못했어요.");
  }
  const out = await handleUploadFile(id, user.id, file);
  if (!out.saved) {
    const dup = "duplicateFile" in out ? out.duplicateFile : null;
    return fail(dup ? 409 : 422, out.reason, { format: out.format, totalLines: out.totalLines, newMessages: 0, duplicates: 0, parseFailures: out.parseFailures, failures: out.failures, duplicateFile: dup });
  }
  const c = out.counts;
  const consent = await analysisConsent(id);
  return ok(
    { ...c, failures: out.failures, chatNames: await chatNamesForTeam(id), analysisAllowed: consent.allConsented, consent },
    `전체 ${c.totalLines}줄 / 새 메시지 ${c.newMessages} / 중복 ${c.duplicates} / 해석 실패 ${c.parseFailures} / 가린 정보 ${c.masked}`,
    201,
  );
});

// GET /api/teams/[id]/uploads — 최근 업로드 10개(누가 올렸는지는 넣지 않음), 아직 분석하지 않은 메시지 수, 대화 속 이름 연결, 분석 동의 현황
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/uploads">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);
  const [rows, [{ unanalyzed }], chatNames, consent] = await Promise.all([
    db()`SELECT id, format, total_lines, new_messages, duplicates, parse_failures, created_at FROM uploads WHERE team_id = ${id} ORDER BY created_at DESC LIMIT 10`,
    db()`SELECT count(*)::int AS unanalyzed FROM chat_messages WHERE team_id = ${id} AND analyzed_at IS NULL AND NOT is_system`,
    chatNamesForTeam(id),
    analysisConsent(id),
  ]);
  return ok({
    items: rows.map((r) => ({ uploadId: r.id, format: r.format, totalLines: r.total_lines, newMessages: r.new_messages, duplicates: r.duplicates, parseFailures: r.parse_failures, uploadedAt: r.created_at })),
    unanalyzed: unanalyzed as number,
    chatNames,
    consent,
    analysisAllowed: consent.allConsented,
  });
});

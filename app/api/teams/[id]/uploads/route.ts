import type { NextRequest } from "next/server";
import { ApiError, handle, notImplemented } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { IdParams, UPLOAD_EXTENSIONS } from "@/schemas/api";

// 임시 상한: Vercel 함수 요청 본문 한도(4.5MB)보다 작게. 7단계에서 파일 크기·줄 수 상한을 다시 정한다.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

// POST /api/teams/[id]/uploads — 카톡 대화 내보내기 TXT·MD 올리기(multipart/form-data, 필드 이름 file)
// 원본 파일은 저장하지 않고 7단계에서 파싱 결과만 저장한다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/uploads">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  await requireTeamMember(user, id);

  if (!req.headers.get("content-type")?.includes("multipart/form-data")) {
    throw new ApiError(415, "파일은 multipart/form-data로 보내 주세요.");
  }
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");

  let file: FormDataEntryValue | null;
  try {
    file = (await req.formData()).get("file");
  } catch {
    throw new ApiError(400, "업로드 요청을 읽지 못했어요.");
  }
  if (!(file instanceof File)) throw new ApiError(400, "올릴 파일(file)이 없어요.");
  const lower = file.name.toLowerCase();
  if (!UPLOAD_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new ApiError(415, "지원하지 않는 형식이에요. 카카오톡 '대화 내보내기'로 만든 TXT 또는 MD 파일을 올려 주세요.");
  }
  if (file.size === 0) throw new ApiError(400, "빈 파일이에요.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");

  return notImplemented("대화 파싱·저장", "7단계");
});

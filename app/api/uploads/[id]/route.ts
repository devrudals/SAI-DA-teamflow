import type { NextRequest } from "next/server";
import { handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { analysisConsent, chatNamesForTeam, uploadTeam } from "@/lib/uploads";
import { progressOf } from "@/lib/analysis/pipeline";
import { IdParams } from "@/schemas/api";

// GET /api/uploads/[id] — 업로드 결과(전체 줄·새 메시지·중복·해석 실패·가린 정보 수), 이름 연결 상태, 정리 진행(단계 조회)
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId); // 다른 팀 업로드면 403
  const [u] = await db()`
    SELECT id, format, total_lines, new_messages, duplicates, parse_failures, masked_count, created_at FROM uploads WHERE id = ${id}`;
  const consent = await analysisConsent(teamId);
  return ok({
    uploadId: u.id,
    teamId,
    format: u.format,
    totalLines: u.total_lines,
    newMessages: u.new_messages,
    duplicates: u.duplicates,
    parseFailures: u.parse_failures,
    masked: u.masked_count,
    progress: await progressOf(id),
    uploadedAt: u.created_at,
    chatNames: await chatNamesForTeam(teamId),
    analysisAllowed: consent.allConsented,
    consent,
  });
});

import type { NextRequest } from "next/server";
import { fail, handle, notFound, ok } from "@/lib/api/response";
import { parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { runAnalysis } from "@/lib/analysis/run";
import { db } from "@/lib/db";
import { createParticipationNudges } from "@/lib/reminders/service";
import { indexTeamSegments } from "@/lib/rag";
import { uploadTeam } from "@/lib/uploads";
import { IdParams } from "@/schemas/api";

// POST /api/uploads/[id]/analyze — 그 팀의 아직 분석하지 않은 메시지를 분석해 대기 후보로 저장한다.
// 팀원 전원 동의가 없으면 409. AI가 실패하면 그 이유(빈 응답·형식 오류·429 …)를 알려 준다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/uploads/[id]/analyze">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const teamId = await uploadTeam(id);
  if (!teamId) throw notFound("업로드");
  await requireTeamMember(user, teamId);
  const [{ t: startedAt }] = await db()`SELECT now() AS t`;
  const r = await runAnalysis(teamId, id);
  // 분석 직후 참여 요청(Hobby Cron은 하루 1번이라 여기서 바로). 누가 받았는지는 응답에 넣지 않는다.
  if (r.analyzedMessages > 0) await createParticipationNudges(teamId, new Date(startedAt as string));
  // 의미 검색 문서(12단계): 새로 분석된 묶음만 임베딩. 실패해도 분석 결과에는 영향 없음
  let ragNote = "";
  if (r.analyzedMessages > 0) {
    try {
      const ix = await indexTeamSegments(teamId, { since: new Date(startedAt as string) });
      ragNote = ix.deferred ? ` 의미 검색 문서 ${ix.created}개를 만들었고 ${ix.deferred}개는 다음에 만들어요.` : "";
    } catch {
      ragNote = " 의미 검색 문서는 만들지 못했어요(키워드 검색은 그대로 돼요).";
    }
  }
  if (r.error && r.analyzedMessages === 0) {
    return fail(r.error.code === "rate_limited" ? 429 : 502, r.error.message, r);
  }
  const total = Object.values(r.candidates).reduce((a, b) => a + b, 0);
  const msg = r.analyzedMessages === 0
    ? "새로 분석할 메시지가 없어요."
    : `메시지 ${r.analyzedMessages}개를 분석해 후보 ${total}개를 만들었어요. 승인한 것만 대시보드에 반영돼요.${r.error ? ` 일부는 실패했어요: ${r.error.message}` : ""}${r.deferredSegments ? ` 남은 대화 묶음 ${r.deferredSegments}개는 다음에 분석해요.` : ""}`;
  return ok(r, msg + ragNote);
});

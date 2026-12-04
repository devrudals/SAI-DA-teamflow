import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { listSubmissions, submitLink } from "@/lib/board/submissions";
import { SUBMISSION_LABEL, lateText } from "@/lib/model/submission";
import { SubmitLinkBody, TaskParams } from "@/schemas/api";

// GET /api/teams/[id]/tasks/[taskId]/submissions — 결과물 제출 상태·이력(팀원 모두). 이 팀 업무가 아니면 404
export const GET = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks/[taskId]/submissions">) => {
  const user = await requireUser(req);
  const { id, taskId } = parseParams(await ctx.params, TaskParams);
  await requireTeamMember(user, id);
  return ok(await listSubmissions(id, taskId));
});

// POST — 결과물 링크 내기(그 업무의 담당자·팀장만, https·2,000자 이하). 다시 내면 이력으로 쌓이고, 진행 상태는 바꾸지 않는다
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/tasks/[taskId]/submissions">) => {
  const user = await requireUser(req);
  const { id, taskId } = parseParams(await ctx.params, TaskParams);
  const m = await requireTeamMember(user, id);
  const { url } = await parseJson(req, SubmitLinkBody);
  const r = await submitLink(id, taskId, url, { id: user.id, role: m.role });
  const late = r.submission.lateMinutes;
  return ok(r, `${late ? SUBMISSION_LABEL.late_submitted : "제출했어요"}${late ? ` (${lateText(late)})` : ""}.${r.askedDone ? " 사이다가 끝남으로 바꿀지 물어볼게요." : ""}`, 201);
});

import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { changeDecision, editItem } from "@/lib/board/edit";
import { ChangeDecisionBody, EditItemBody, IdParams } from "@/schemas/api";

// PATCH /api/teams/[id]/items — 팀 현황 항목 고치기(업무·결정·논의·주제 이름·주제 합치기). 고친 사람·바뀐 기록이 남고 되돌릴 수 있다.
// 다른 사람이 맡은 업무의 담당·마감·상태는 그 사람이나 팀장만(403).
export const PATCH = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/items">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const body = await parseJson(req, EditItemBody);
  const r = await editItem(id, body, { id: user.id, role: m.role });
  return ok(r, body.entity === "topic" && "mergeInto" in body.set ? "주제를 합쳤어요. 되돌릴 수 있어요." : "고쳤어요. 되돌릴 수 있어요.");
});

// POST /api/teams/[id]/items — 결정이 바뀌었을 때 새 결정으로 기록(바뀌기 전 결정과 이어짐). 다른 팀원에게 확인 요청이 간다.
export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/teams/[id]/items">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const m = await requireTeamMember(user, id);
  const body = await parseJson(req, ChangeDecisionBody);
  return ok(await changeDecision(id, body.decisionId, body.content, { id: user.id, role: m.role }), "바뀐 결정을 기록했어요. 팀원들에게 확인을 부탁했어요.", 201);
});

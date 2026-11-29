import type { NextRequest } from "next/server";
import { ApiError, handle, notFound, ok } from "@/lib/api/response";
import { parseJson, parseParams } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { db } from "@/lib/db";
import { ExtractionDecisionBody, IdParams } from "@/schemas/api";

// POST /api/extractions/[id]/decide — AI 후보 승인·수정·거절. 팀장 또는 그 업무의 담당자만.
// 승인(수정 포함)한 것만 tasks·decisions(대시보드)에 넣는다. topic·issue는 승인 기록만 남는다.
const EDITABLE: Record<string, string[]> = {
  task: ["title", "assigneeUserId", "due"],
  decision: ["content"],
  undecided: ["content"],
  topic: ["summary"],
  issue: ["summary"],
};

export const POST = handle(async (req: NextRequest, ctx: RouteContext<"/api/extractions/[id]/decide">) => {
  const user = await requireUser(req);
  const { id } = parseParams(await ctx.params, IdParams);
  const body = await parseJson(req, ExtractionDecisionBody);
  const sql = db();
  const [ex] = await sql`SELECT id, team_id, kind, content, evidence_message_ids, status FROM extractions WHERE id = ${id}`;
  if (!ex) throw notFound("분석 후보");
  const me = await requireTeamMember(user, ex.team_id as string);
  const content = { ...(ex.content as Record<string, unknown>) };
  if (!(me.role === "leader" || (ex.kind === "task" && content.assigneeUserId === user.id))) {
    throw new ApiError(403, "팀장이나 그 업무의 담당자만 결정할 수 있어요.");
  }
  if (ex.status !== "pending") throw new ApiError(409, "이미 결정된 후보예요.");

  if (body.decision === "reject") {
    await sql`UPDATE extractions SET status = 'rejected', decided_by = ${user.id}, decided_at = now() WHERE id = ${id} AND status = 'pending'`;
    return ok({ status: "rejected" }, "거절했어요. 대시보드에 반영되지 않아요.");
  }

  if (body.decision === "edit") {
    const allowed = EDITABLE[ex.kind as string] ?? [];
    for (const [k, v] of Object.entries(body.edited)) {
      if (!allowed.includes(k)) throw new ApiError(400, `이 후보에서는 '${k}'를 고칠 수 없어요.`);
      if (k === "due" && v !== null && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ApiError(400, "마감은 YYYY-MM-DD 형식이어야 해요.");
      if (k === "title" && (!v || v.length > 100)) throw new ApiError(400, "제목은 1~100자여야 해요.");
      if (k === "assigneeUserId" && v !== null) {
        const found = await sql`SELECT 1 FROM team_members WHERE team_id = ${ex.team_id} AND user_id = ${v}`;
        if (!found.length) throw new ApiError(400, "이 팀의 구성원만 담당자로 정할 수 있어요.");
      }
      content[k] = v;
      if (k === "due") content.dueComputed = false; // 사람이 정한 날짜
      if (k === "assigneeUserId") content.assigneeNote = null;
    }
  }

  const evidence = ex.evidence_message_ids as string[];
  const queries = [
    sql`UPDATE extractions SET status = 'approved', content = ${JSON.stringify(content)}, decided_by = ${user.id}, decided_at = now() WHERE id = ${id} AND status = 'pending'`,
  ];
  if (ex.kind === "task") {
    const assignee = (content.assigneeUserId as string | null) ?? null;
    const due = (content.due as string | null) ?? null;
    queries.push(sql`
      INSERT INTO tasks (team_id, title, assignee_user_id, due, due_computed, status, evidence_message_ids, source_extraction_id)
      VALUES (${ex.team_id}, ${String(content.title)}, ${assignee}, ${due}, ${Boolean(content.dueComputed)},
              ${assignee && due ? "planned" : "needs_check"}, ${evidence}, ${id})`);
  } else if (ex.kind === "decision" || ex.kind === "undecided") {
    queries.push(sql`
      INSERT INTO decisions (team_id, content, kind, evidence_message_ids, source_extraction_id)
      VALUES (${ex.team_id}, ${String(content.content)}, ${ex.kind === "decision" ? "decided" : "undecided"}, ${evidence}, ${id})`);
  }
  await sql.transaction(queries);
  return ok({ status: "approved" }, ex.kind === "task" || ex.kind === "decision" || ex.kind === "undecided" ? "승인했어요. 팀 대시보드에 반영됐어요." : "승인했어요.");
});

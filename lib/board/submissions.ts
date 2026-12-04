import "server-only";
import { ApiError, notFound } from "@/lib/api/response";
import { db } from "@/lib/db";
import { checkLink, submissionState, type SubmissionState } from "@/lib/model/submission";

// 결과물 제출(B안 통합 P9). 제출은 그 업무의 담당자와 팀장만, 조회는 팀원 모두.
// 제출 시각은 DB 서버 시각(now()), 지각 분도 같은 문장에서 서버가 계산한다(마감 다음 날 00:00 서울 이후면 지각, 올림·최소 1분).
// 다시 내면 행을 지우지 않고 쌓는다(이력). 링크를 내도 업무 진행 상태는 바꾸지 않는다.
// 담당자가 처음 냈고 아직 끝나지 않은 업무면 사이다가 "끝남으로 바꿀까요?"를 한 번만 묻는다(개인 요청 status_check, 같은 업무는 한 번만).

type Actor = { id: string; role: "leader" | "member" };
export type Submission = { id: string; url: string; submittedAt: string; lateMinutes: number; submittedBy: { userId: string; name: string } | null };
export type SubmissionInfo = { state: SubmissionState; count: number; latestAt: string | null; items: Submission[] };

async function taskOf(teamId: string, taskId: string) {
  const [t] = await db()`SELECT id, title, assignee_user_id, to_char(due, 'YYYY-MM-DD') AS due, status FROM tasks WHERE id = ${taskId} AND team_id = ${teamId} AND reverted_at IS NULL`;
  if (!t) throw notFound("업무");
  return t as { id: string; title: string; assignee_user_id: string | null; due: string | null; status: string };
}

export async function listSubmissions(teamId: string, taskId: string): Promise<SubmissionInfo> {
  const t = await taskOf(teamId, taskId);
  const rows = await db()`
    SELECT s.id, s.url, s.submitted_at, s.late_minutes, s.submitted_by, u.nickname
    FROM task_submissions s LEFT JOIN users u ON u.id = s.submitted_by
    WHERE s.task_id = ${taskId} AND s.team_id = ${teamId} ORDER BY s.submitted_at DESC, s.id`;
  const items = rows.map((r): Submission => ({
    id: r.id as string, url: r.url as string, submittedAt: new Date(r.submitted_at as string).toISOString(), lateMinutes: r.late_minutes as number,
    submittedBy: r.submitted_by ? { userId: r.submitted_by as string, name: (r.nickname as string | null) ?? "닉네임 없음" } : null,
  }));
  return { state: submissionState(t.due, items, new Date()), count: items.length, latestAt: items[0]?.submittedAt ?? null, items };
}

export async function submitLink(teamId: string, taskId: string, rawUrl: string, actor: Actor) {
  const link = checkLink(rawUrl);
  if ("error" in link) throw new ApiError(400, link.error);
  const sql = db();
  const t = await taskOf(teamId, taskId);
  if (actor.role !== "leader" && t.assignee_user_id !== actor.id) throw new ApiError(403, "결과물은 그 업무의 담당자나 팀장만 낼 수 있어요.");
  const byOwner = t.assignee_user_id === actor.id;
  const q: unknown[] = [sql`
    INSERT INTO task_submissions (team_id, task_id, submitted_by, url, submitted_at, late_minutes)
    SELECT ${teamId}::uuid, ${taskId}::uuid, ${actor.id}::uuid, ${link.url}::text, now(),
           CASE WHEN ${t.due}::date IS NULL OR now() < (${t.due}::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul' THEN 0
                ELSE greatest(1, ceil(extract(epoch FROM now() - ((${t.due}::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul')) / 60))::int END
    RETURNING id, submitted_at, late_minutes`];
  if (byOwner && t.status !== "done") q.push(sql`
    INSERT INTO nudges (team_id, recipient_user_id, kind, topic, body, link_path, related_task_id, nudge_key)
    VALUES (${teamId}, ${actor.id}, 'status_check', ${t.title.slice(0, 80)}, '결과물을 냈어요. 이 일을 끝남으로 바꿀까요? 아직이면 그대로 두면 돼요.', '/team', ${taskId}, ${`submitted:${taskId}`})
    ON CONFLICT DO NOTHING RETURNING id`);
  const [ins, ask] = (await sql.transaction(q as never)) as Record<string, unknown>[][];
  const s = ins[0];
  return {
    submission: { id: s.id as string, url: link.url, submittedAt: new Date(s.submitted_at as string).toISOString(), lateMinutes: s.late_minutes as number },
    askedDone: !!ask?.length, // 이번에 처음 "끝남으로 바꿀까요?"를 물었는지
    status: t.status, // 진행 상태는 그대로
  };
}

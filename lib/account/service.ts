import "server-only";
import { ApiError } from "@/lib/api/response";
import { db } from "@/lib/db";
import { unlinkUser } from "@/lib/kakao/api";
import { getValidAccessToken } from "@/lib/kakao/tokens";

// 데이터 삭제(13+ 개선). 무엇이 지워지고 무엇이 남는지는 삭제 전에 화면에서 이 미리보기로 보여 준다.

// 내가 유일한 팀장인 팀: 다른 팀장을 정하거나 팀을 지워야 탈퇴할 수 있다.
const SOLE_LEADER_TEAMS = (userId: string) => db()`
  SELECT t.id, t.name, (SELECT count(*)::int FROM team_members x WHERE x.team_id = t.id) AS members
  FROM team_members me JOIN teams t ON t.id = me.team_id
  WHERE me.user_id = ${userId} AND me.role = 'leader'
    AND NOT EXISTS (SELECT 1 FROM team_members o WHERE o.team_id = me.team_id AND o.role = 'leader' AND o.user_id <> ${userId})
  ORDER BY t.created_at`;

export async function deletionPreview(userId: string) {
  const [blocking, [c]] = await Promise.all([
    SOLE_LEADER_TEAMS(userId),
    db()`
      SELECT
        (SELECT count(*)::int FROM team_members WHERE user_id = ${userId}) AS teams,
        (SELECT count(*)::int FROM letters WHERE sender_user_id = ${userId}) AS originals,
        (SELECT count(*)::int FROM letters WHERE sender_user_id = ${userId} AND status = 'sent') AS delivered,
        (SELECT count(*)::int FROM letters WHERE recipient_user_id = ${userId} AND status = 'sent') AS received,
        (SELECT count(*)::int FROM chat_messages WHERE member_user_id = ${userId}) AS linked_messages,
        EXISTS (SELECT 1 FROM kakao_tokens WHERE user_id = ${userId}) AS kakao`,
  ]);
  return {
    blockingTeams: blocking.map((t) => ({ id: t.id as string, name: t.name as string, members: t.members as number })),
    teams: c.teams as number,
    letterOriginals: c.originals as number, // 내가 쓴 편지 원문(모두 지움)
    deliveredLetters: c.delivered as number, // 그중 이미 전달된 것(순화본만 받은 사람에게 남김)
    receivedLetters: c.received as number, // 내가 받은 편지(함께 지움)
    linkedMessages: c.linked_messages as number, // 팀 대화 속 내 메시지(팀 데이터라 남음, 나와의 연결만 끊음)
    kakaoConnected: c.kakao as boolean,
  };
}

export type UnlinkResult = "unlinked" | "not_connected" | "failed";

// 탈퇴: 카카오 연결 끊기 → (유일한 팀장이 아니면) 전달된 편지의 보낸 사람·원문 비우기 + 계정 삭제를 한 트랜잭션으로.
// 계정을 지우면 카카오 토큰·팀 참여·초안 편지·받은 편지·개인 요청·알림 기록·사이다 대화 기록이 함께 지워진다(ON DELETE CASCADE).
export async function deleteAccount(userId: string): Promise<{ unlink: UnlinkResult }> {
  const blocking = await SOLE_LEADER_TEAMS(userId);
  if (blocking.length) {
    throw new ApiError(409, "내가 유일한 팀장인 팀이 있어 탈퇴할 수 없어요. 다른 팀장을 정하거나 팀을 삭제해 주세요.", {
      blockingTeams: blocking.map((t) => ({ id: t.id, name: t.name })),
    });
  }

  let unlink: UnlinkResult = "not_connected";
  try {
    unlink = (await db()`SELECT 1 FROM kakao_tokens WHERE user_id = ${userId}`).length ? "failed" : "not_connected";
    if (unlink === "failed") {
      await unlinkUser(await getValidAccessToken(userId));
      unlink = "unlinked";
    }
  } catch {
    // 토큰 만료·카카오 장애여도 탈퇴는 진행한다. 화면에서 카카오 계정에서 직접 끊는 방법을 알려 준다.
    unlink = "failed";
  }

  // 위 확인과 지우는 사이에 팀장이 바뀌는 경우를 막으려고 두 문장 모두 같은 조건(내가 유일한 팀장인 팀이 없음)을 다시 건다.
  const sql = db();
  const [, deleted] = await sql.transaction([
    sql`UPDATE letters SET sender_user_id = NULL, original_enc = NULL
        WHERE sender_user_id = ${userId} AND status = 'sent'
          AND NOT EXISTS (SELECT 1 FROM team_members me WHERE me.user_id = ${userId} AND me.role = 'leader'
            AND NOT EXISTS (SELECT 1 FROM team_members o WHERE o.team_id = me.team_id AND o.role = 'leader' AND o.user_id <> ${userId}))`,
    sql`DELETE FROM users WHERE id = ${userId}
          AND NOT EXISTS (SELECT 1 FROM team_members me WHERE me.user_id = ${userId} AND me.role = 'leader'
            AND NOT EXISTS (SELECT 1 FROM team_members o WHERE o.team_id = me.team_id AND o.role = 'leader' AND o.user_id <> ${userId}))
        RETURNING id`,
  ]);
  if (!(deleted as unknown[]).length) throw new ApiError(409, "팀장 정보가 바뀌어 탈퇴하지 않았어요. 다시 확인해 주세요.");
  return { unlink };
}

// 팀 삭제(팀장만, 팀 이름을 똑같이 입력해야 함). 팀의 대화·업무·결정·공지·편지·요청·검색 문서가 모두 지워진다.
export async function deleteTeam(teamId: string, confirmName: string) {
  const [t] = await db()`SELECT name FROM teams WHERE id = ${teamId}`;
  if (!t) throw new ApiError(404, "팀을 찾을 수 없어요.");
  if (confirmName.trim() !== (t.name as string).trim()) throw new ApiError(400, "팀 이름이 같지 않아요. 정확히 입력해 주세요.");
  await db()`DELETE FROM teams WHERE id = ${teamId}`;
  return { name: t.name as string };
}

// 팀 삭제 전에 보여 줄 숫자
export async function teamCounts(teamId: string) {
  const [c] = await db()`
    SELECT
      (SELECT count(*)::int FROM team_members WHERE team_id = ${teamId}) AS members,
      (SELECT count(*)::int FROM chat_messages WHERE team_id = ${teamId}) AS messages,
      (SELECT count(*)::int FROM uploads WHERE team_id = ${teamId}) AS uploads,
      (SELECT count(*)::int FROM tasks WHERE team_id = ${teamId}) AS tasks,
      (SELECT count(*)::int FROM decisions WHERE team_id = ${teamId}) AS decisions,
      (SELECT count(*)::int FROM notices WHERE team_id = ${teamId}) AS notices,
      (SELECT count(*)::int FROM letters WHERE team_id = ${teamId}) AS letters,
      (SELECT count(*)::int FROM extractions WHERE team_id = ${teamId} AND status = 'pending') AS pending`;
  return c as { members: number; messages: number; uploads: number; tasks: number; decisions: number; notices: number; letters: number; pending: number };
}

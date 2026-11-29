import "server-only";
import { ApiError } from "@/lib/api/response";
import { db } from "@/lib/db";
import type { SessionUser } from "./session";

// 팀 데이터 접근 확인: 로그인한 사람이 그 팀 구성원인지 DB(team_members)에서 본다.
export type TeamMembership = { teamId: string; userId: string; role: "leader" | "member" };

export async function requireTeamMember(user: SessionUser, teamId: string): Promise<TeamMembership> {
  const rows = await db()`SELECT role FROM team_members WHERE team_id = ${teamId} AND user_id = ${user.id}`;
  // 팀이 없는 경우와 구성원이 아닌 경우를 같은 응답으로 돌려 팀 존재 여부를 알려 주지 않는다.
  if (rows.length === 0) throw new ApiError(403, "이 팀의 데이터에 접근할 수 없어요.");
  return { teamId, userId: user.id, role: rows[0].role as TeamMembership["role"] };
}

export async function requireTeamLeader(user: SessionUser, teamId: string): Promise<TeamMembership> {
  const m = await requireTeamMember(user, teamId);
  if (m.role !== "leader") throw new ApiError(403, "팀장만 할 수 있어요.");
  return m;
}

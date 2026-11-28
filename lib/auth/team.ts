import "server-only";
import { ApiError } from "@/lib/api/response";
import type { SessionUser } from "./session";

// 팀 데이터 접근 확인: 로그인한 사람이 그 팀 구성원인지 서버에서 본다.
// 5단계에서 team_members 테이블 조회로 바꾼다. 지금은 개발용 임시 구성원 목록만 있다.
const DEV_TEAM_MEMBERS: Record<string, { userId: string; role: "leader" | "member" }[]> = {
  "T-demo": [
    { userId: "m1", role: "leader" },
    { userId: "m2", role: "leader" },
    { userId: "m3", role: "member" },
    { userId: "m4", role: "member" },
    { userId: "m5", role: "member" },
  ],
};

export type TeamMembership = { teamId: string; userId: string; role: "leader" | "member" };

export async function requireTeamMember(user: SessionUser, teamId: string): Promise<TeamMembership> {
  const m = DEV_TEAM_MEMBERS[teamId]?.find((x) => x.userId === user.id);
  // 팀이 없는 경우와 구성원이 아닌 경우를 같은 응답으로 돌려 팀 존재 여부를 알려 주지 않는다.
  if (!m) throw new ApiError(403, "이 팀의 데이터에 접근할 수 없어요.");
  return { teamId, userId: user.id, role: m.role };
}

export async function requireTeamLeader(user: SessionUser, teamId: string): Promise<TeamMembership> {
  const m = await requireTeamMember(user, teamId);
  if (m.role !== "leader") throw new ApiError(403, "팀장만 할 수 있어요.");
  return m;
}

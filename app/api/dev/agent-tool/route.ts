import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { executeTool } from "@/lib/agent/tools";
import { kstDate } from "@/lib/reminders/rules";
import { IdSchema } from "@/schemas/api";

// POST /api/dev/agent-tool — 개발용(next dev에서만): AI 없이 에이전트 도구 하나를 직접 실행해 데이터 범위를 점검한다.
const Body = z.object({ teamId: IdSchema, name: z.string().max(40), args: z.record(z.string(), z.unknown()).default({}) });
export const POST = handle(async (req: NextRequest) => {
  if (process.env.NODE_ENV !== "development") throw new ApiError(404, "찾을 수 없어요.");
  const user = await requireUser(req);
  const b = await parseJson(req, Body);
  await requireTeamMember(user, b.teamId);
  try {
    return ok(await executeTool({ user, teamId: b.teamId, today: kstDate() }, b.name, b.args));
  } catch (e) {
    throw new ApiError(400, (e as Error).message);
  }
});

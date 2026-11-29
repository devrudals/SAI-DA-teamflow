import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";
import { deletionPreview } from "@/lib/account/service";

// GET /api/me/deletion — 탈퇴하면 지워지는 것·남는 것(숫자)과 탈퇴를 막는 팀(내가 유일한 팀장)
export const GET = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  return ok(await deletionPreview(user.id));
});

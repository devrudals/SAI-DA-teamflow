import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { requireUser } from "@/lib/auth/session";

// GET /api/nudges — 나에게 온 개인 참여 요청·리마인드(본인 것만. 다른 사람 것은 조회 경로 자체가 없음)
export const GET = handle(async (req: NextRequest) => {
  await requireUser(req);
  return ok({ items: [] }, "받은 요청이 없어요.");
});

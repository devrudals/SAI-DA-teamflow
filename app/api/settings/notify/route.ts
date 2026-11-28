import type { NextRequest } from "next/server";
import { handle, notImplemented } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { NotifySettingsBody } from "@/schemas/api";

// POST /api/settings/notify — 카톡 「나에게 보내기」 알림 켜기/끄기, 알림 받지 않는 시간(quietHours: null이면 해제)
export const POST = handle(async (req: NextRequest) => {
  await requireUser(req);
  await parseJson(req, NotifySettingsBody);
  return notImplemented("알림 설정 저장", "5·6단계");
});

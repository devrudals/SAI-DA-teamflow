import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { rewriteForProfessor } from "@/lib/letters/service";
import { ProfessorRewriteBody } from "@/schemas/api";

// POST /api/letters/professor — 교수님께 보낼 글 다듬기(P10). 앱에서 보내지 않고 순화본만 돌려준다(화면에서 복사).
// 원문·순화본은 저장하지 않는다(편지 행·대화 기록 없음). 같은 재작성 원칙·서버 점검을 쓴다. 팀원만.
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await parseJson(req, ProfessorRewriteBody);
  const r = await rewriteForProfessor(user, body);
  return ok(r, r.risk.flagged ? r.risk.policy!.guidanceTitle : "다듬어 봤어요. 복사해서 직접 보내 주세요. 앱에서는 보내지 않아요.");
});

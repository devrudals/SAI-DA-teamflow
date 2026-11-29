import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { indexTeamSegments, semanticSearch } from "@/lib/rag";
import { IdSchema } from "@/schemas/api";

// POST /api/dev/rag — 개발용(next dev에서만): 의미 검색 문서 만들기(index) / 검색(search). 임베딩 요청을 쓴다(무료 한도 주의).
const Body = z.object({ teamId: IdSchema, action: z.enum(["index", "search"]), query: z.string().trim().min(1).max(200).optional() });
export const POST = handle(async (req: NextRequest) => {
  if (process.env.NODE_ENV !== "development") throw new ApiError(404, "찾을 수 없어요.");
  const user = await requireUser(req);
  const b = await parseJson(req, Body);
  await requireTeamMember(user, b.teamId);
  try {
    if (b.action === "index") return ok(await indexTeamSegments(b.teamId));
    if (!b.query) throw new ApiError(400, "query가 필요해요.");
    return ok(await semanticSearch(b.teamId, b.query));
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(502, (e as Error).message);
  }
});

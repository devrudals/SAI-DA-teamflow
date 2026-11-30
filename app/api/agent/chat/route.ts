import type { NextRequest } from "next/server";
import { ApiError, fail, handle, ok } from "@/lib/api/response";
import { parseJson } from "@/lib/api/validate";
import { requireUser } from "@/lib/auth/session";
import { requireTeamMember } from "@/lib/auth/team";
import { runSaidaAgent } from "@/lib/agent/run";
import { analysisConsent, handleUploadFile, MAX_UPLOAD_BYTES } from "@/lib/uploads";
import { AgentChatBody } from "@/schemas/api";

// POST /api/agent/chat — 개인 전담 에이전트 '사이다'. 로그인한 사용자의 그 팀 데이터만 조회하고, 작업은 제안·초안까지만.
// JSON {teamId, message} 또는 multipart(teamId, message, file): 첨부 파일은 7단계 업로드 절차로 저장하고 결과를 요약해 준다.
// (AI 분석(8단계)은 무료 한도를 아끼려고 자동으로 돌리지 않고, 업로드 화면에서 사람이 시작한다.)
export const POST = handle(async (req: NextRequest) => {
  const user = await requireUser(req);
  let teamId: string;
  let message: string;
  let attachmentNote: string | undefined;
  if (req.headers.get("content-type")?.includes("multipart/form-data")) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024) throw new ApiError(413, "파일이 너무 커요. 4MB 이하로 올려 주세요.");
    const form = await req.formData().catch(() => {
      throw new ApiError(400, "요청을 읽지 못했어요.");
    });
    const body = AgentChatBody.safeParse({ teamId: form.get("teamId"), message: form.get("message") || "첨부한 대화 파일을 올렸어. 결과를 요약해 줘." });
    if (!body.success) throw new ApiError(400, "요청 값이 올바르지 않아요.", { issues: body.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
    ({ teamId, message } = body.data);
    await requireTeamMember(user, teamId);
    const out = await handleUploadFile(teamId, user.id, form.get("file"));
    const consent = await analysisConsent(teamId);
    attachmentNote = out.saved
      ? `저장함 · 전체 ${out.counts.totalLines}줄 / 새 메시지 ${out.counts.newMessages} / 중복 ${out.counts.duplicates} / 해석 실패 ${out.counts.parseFailures} · 업로드 ID ${out.counts.uploadId} · AI 분석 ${consent.allConsented ? "가능(업로드 화면에서 시작)" : `불가(팀원 동의 ${consent.consented}/${consent.total})`}`
      : `저장하지 않음 · ${out.reason} (전체 ${out.totalLines}줄, 해석 실패 ${out.parseFailures})`;
  } else {
    ({ teamId, message } = await parseJson(req, AgentChatBody));
    await requireTeamMember(user, teamId);
  }
  const run = await runSaidaAgent(user, teamId, message, attachmentNote);
  const meta = { toolsUsed: run.toolLog, llmCalls: run.llmCalls, ms: run.ms, removedCitations: run.removedCitations, plainText: run.plainText, attachment: attachmentNote ?? null };
  if (!run.output) return fail(run.error?.code === "rate_limited" ? 429 : 502, run.error?.message ?? "사이다가 답하지 못했어요.", meta);
  return ok({ ...run.output, evidence: run.evidence, applied: run.applied, ...meta });
});

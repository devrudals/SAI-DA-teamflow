import "server-only";
import { randomUUID } from "node:crypto";
import { getAiClient } from "@/lib/ai/client";
import { callStructured, StructuredError, type AttemptLog, type ChatClient } from "@/lib/ai/structured";
import { ApiError } from "@/lib/api/response";
import { requireTeamMember } from "@/lib/auth/team";
import type { SessionUser } from "@/lib/auth/session";
import { decrypt, encrypt } from "@/lib/crypto/aes";
import { db } from "@/lib/db";
import { getAiConfig, getTokenEncryptionKey } from "@/lib/env";
import { sendKakaoToMe } from "@/tools/sendKakaoToMe";
import { RISK_POLICY } from "./risk-policy";
import { buildSoftenPrompt, checkSoftened, SOFTEN_SYSTEM_PROMPT, SoftenOutput, softenJsonSchema, unusableSoftened, type Audience, type Tone } from "./soften";

// 마음의 편지: 털어놓기(원문 암호화) → AI 순화 → 보낸 사람 검토·수정 → 승인 후 전달.
// 원문은 보낸 사람만 볼 수 있다. 받는 사람에게는 승인된 순화본만 '사이다' 이름으로 간다. 읽음 여부는 저장하지 않는다.

export const SEND_LIMITS = { sameRecipientMinutes: 10, perDay: 10 }; // 같은 받는 사람에게 10분에 1통, 하루 10통

const aad = (letterId: string) => `letter:${letterId}:original`;

async function soften(text: string, anonymous: boolean, toTeam: boolean, client?: ChatClient, opts: { tone?: Tone; audience?: Audience } = {}) {
  const { model, provider } = getAiConfig();
  try {
    const r = await callStructured({
      client: client ?? (getAiClient().client as unknown as ChatClient),
      model,
      system: SOFTEN_SYSTEM_PROMPT,
      user: buildSoftenPrompt(text, { anonymous, toTeam, ...opts }),
      schema: SoftenOutput,
      jsonSchema: softenJsonSchema(),
      schemaName: "letter_soften",
      maxTokens: 3000,
      openrouter: provider === "openrouter",
      validate: (d) => unusableSoftened(text, d.softened),
    });
    return r;
  } catch (e) {
    if (e instanceof StructuredError) {
      // 실패하면 예시를 꾸며내지 않고 이유만 돌려준다
      throw new ApiError(e.code === "rate_limited" ? 429 : 502, `사이다가 다듬지 못했어요. ${e.message}`, { attempts: e.attempts });
    }
    throw e;
  }
}

async function senderNames(user: SessionUser, teamId: string): Promise<string[]> {
  const [r] = await db()`
    SELECT u.nickname, tm.aliases FROM users u JOIN team_members tm ON tm.user_id = u.id AND tm.team_id = ${teamId} WHERE u.id = ${user.id}`;
  return [r?.nickname as string | null, ...((r?.aliases as string[]) ?? [])].filter((x): x is string => !!x);
}

export type DraftView = {
  id: string;
  teamId: string;
  original: string; // 보낸 사람에게만
  softened: string | null;
  changes: { from: string; to: string; reason: string }[];
  keptRequests: string[];
  warnings: string[];
  anonymous: boolean;
  toTeam: boolean;
  recipientNickname: string | null;
  status: string;
  risk: { flagged: boolean; reason: string | null; policy: typeof RISK_POLICY | null };
  attempts?: AttemptLog[];
};

async function loadOwn(user: SessionUser, id: string) {
  const [l] = await db()`
    SELECT l.*, u.nickname AS recipient_nickname FROM letters l LEFT JOIN users u ON u.id = l.recipient_user_id WHERE l.id = ${id}`;
  // 다른 사람의 편지는 있어도 없는 것처럼 응답한다(원문 보호)
  if (!l || l.sender_user_id !== user.id) throw new ApiError(404, "편지를 찾을 수 없어요.");
  return l;
}

function view(l: Record<string, unknown>, attempts?: AttemptLog[]): DraftView {
  const id = l.id as string;
  return {
    id,
    teamId: l.team_id as string,
    original: decrypt(getTokenEncryptionKey(), l.original_enc as string, aad(id)),
    softened: (l.softened as string | null) ?? null,
    changes: (l.changes as DraftView["changes"]) ?? [],
    keptRequests: (l.kept_requests as string[]) ?? [],
    warnings: (l.check_warnings as string[]) ?? [],
    anonymous: l.anonymous as boolean,
    toTeam: l.recipient_user_id === null,
    recipientNickname: (l.recipient_nickname as string | null) ?? null,
    status: l.status as string,
    risk: { flagged: l.risk_flag as boolean, reason: (l.risk_reason as string | null) ?? null, policy: l.risk_flag ? RISK_POLICY : null },
    attempts,
  };
}

export async function createDraft(
  user: SessionUser,
  input: { teamId: string; text: string; recipient: { type: "member"; memberId: string } | { type: "team" }; anonymous: boolean; tone?: Tone },
  client?: ChatClient,
): Promise<DraftView> {
  await requireTeamMember(user, input.teamId);
  const recipientId = input.recipient.type === "member" ? input.recipient.memberId : null;
  if (recipientId === user.id) throw new ApiError(400, "자기 자신에게는 편지를 보낼 수 없어요.");
  if (recipientId) {
    const found = await db()`SELECT 1 FROM team_members WHERE team_id = ${input.teamId} AND user_id = ${recipientId}`;
    if (!found.length) throw new ApiError(400, "받는 사람은 같은 팀의 팀원이어야 해요.");
  }
  const r = await soften(input.text, input.anonymous, recipientId === null, client, { tone: input.tone });
  const id = randomUUID();
  const warnings = checkSoftened(input.text, r.data.softened, { anonymous: input.anonymous, senderNames: await senderNames(user, input.teamId) });
  const [l] = await db()`
    INSERT INTO letters (id, team_id, sender_user_id, recipient_user_id, original_enc, softened, changes, kept_requests, check_warnings, anonymous, risk_flag, risk_reason)
    VALUES (${id}, ${input.teamId}, ${user.id}, ${recipientId}, ${encrypt(getTokenEncryptionKey(), input.text, aad(id))},
            ${r.data.softened}, ${JSON.stringify(r.data.changes)}, ${JSON.stringify(r.data.keptRequests)}, ${JSON.stringify(warnings)},
            ${input.anonymous}, ${r.data.riskFlag.flagged}, ${r.data.riskFlag.reason})
    RETURNING *`;
  const [n] = recipientId ? await db()`SELECT nickname FROM users WHERE id = ${recipientId}` : [null];
  return view({ ...l, recipient_nickname: n?.nickname ?? null }, r.attempts);
}

export async function getDraft(user: SessionUser, id: string) {
  return view(await loadOwn(user, id));
}

// 다시 다듬기: 같은 원문으로 AI를 다시 부른다(초안일 때만)
export async function resoften(user: SessionUser, id: string, client?: ChatClient, tone?: Tone) {
  const l = await loadOwn(user, id);
  if (l.status !== "draft") throw new ApiError(409, "이미 보냈거나 보내지 않기로 한 편지예요.");
  const original = decrypt(getTokenEncryptionKey(), l.original_enc as string, aad(id));
  const r = await soften(original, l.anonymous as boolean, l.recipient_user_id === null, client, { tone });
  const warnings = checkSoftened(original, r.data.softened, { anonymous: l.anonymous as boolean, senderNames: await senderNames(user, l.team_id as string) });
  const [u] = await db()`
    UPDATE letters SET softened = ${r.data.softened}, changes = ${JSON.stringify(r.data.changes)}, kept_requests = ${JSON.stringify(r.data.keptRequests)},
      check_warnings = ${JSON.stringify(warnings)}, risk_flag = ${r.data.riskFlag.flagged}, risk_reason = ${r.data.riskFlag.reason}
    WHERE id = ${id} AND status = 'draft' RETURNING *`;
  return view({ ...u, recipient_nickname: l.recipient_nickname }, r.attempts);
}

// 교수님께 보낼 글(P10): 앱에서 보내지 않고 순화본만 돌려준다(복사용). 원문·순화본 모두 저장하지 않는다(편지 행·대화 기록·agent_traces 없음).
// 팀원만 쓸 수 있고, 같은 순화 규칙과 서버 점검(핵심 표현 빠짐·길이)을 그대로 쓴다. 보낸 사람 본인이 보내는 글이라 익명 점검은 하지 않는다.
export async function rewriteForProfessor(user: SessionUser, input: { teamId: string; text: string; tone?: Tone }, client?: ChatClient) {
  await requireTeamMember(user, input.teamId);
  const r = await soften(input.text, false, false, client, { tone: input.tone, audience: "professor" });
  const warnings = checkSoftened(input.text, r.data.softened, { anonymous: false, senderNames: [] });
  return {
    softened: r.data.softened, changes: r.data.changes, keptRequests: r.data.keptRequests, warnings,
    risk: { flagged: r.data.riskFlag.flagged, reason: r.data.riskFlag.reason, policy: r.data.riskFlag.flagged ? RISK_POLICY : null },
    tone: input.tone ?? "soft", attempts: r.attempts.length,
  };
}

// 보낸 사람이 초안을 고침: 순화본 직접 고치기, 받는 사람·익명 바꾸기(P5 편지 모드 카드). 보낸 사람만(아니면 404), 초안일 때만.
// 익명을 바꾸면 순화본의 이름 경고를 다시 계산한다(익명으로 바꿨으면 [다시 다듬기]를 권함).
export async function editDraft(user: SessionUser, id: string, edit: { softened?: string; recipient?: { type: "member"; memberId: string } | { type: "team" }; anonymous?: boolean }) {
  const l = await loadOwn(user, id);
  if (l.status !== "draft") throw new ApiError(409, "이미 보냈거나 보내지 않기로 한 편지예요.");
  let recipientId = l.recipient_user_id as string | null;
  if (edit.recipient) {
    recipientId = edit.recipient.type === "member" ? edit.recipient.memberId : null;
    if (recipientId === user.id) throw new ApiError(400, "자기 자신에게는 편지를 보낼 수 없어요.");
    if (recipientId) {
      const found = await db()`SELECT 1 FROM team_members WHERE team_id = ${l.team_id} AND user_id = ${recipientId}`;
      if (!found.length) throw new ApiError(400, "받는 사람은 같은 팀의 팀원이어야 해요.");
    }
  }
  const anonymous = edit.anonymous ?? (l.anonymous as boolean);
  const softened = edit.softened ?? (l.softened as string);
  const original = decrypt(getTokenEncryptionKey(), l.original_enc as string, aad(id));
  const warnings = checkSoftened(original, softened, { anonymous, senderNames: await senderNames(user, l.team_id as string) });
  const [u] = await db()`
    UPDATE letters SET softened = ${softened}, recipient_user_id = ${recipientId}, anonymous = ${anonymous}, check_warnings = ${JSON.stringify(warnings)}
    WHERE id = ${id} AND status = 'draft' AND sender_user_id = ${user.id} RETURNING *`;
  const [n] = recipientId ? await db()`SELECT nickname FROM users WHERE id = ${recipientId}` : [null];
  return view({ ...u, recipient_nickname: n?.nickname ?? null });
}
export const editSoftened = (user: SessionUser, id: string, softened: string) => editDraft(user, id, { softened });

// 보내지 않기(보류)
export async function hold(user: SessionUser, id: string) {
  const l = await loadOwn(user, id);
  if (l.status !== "draft") throw new ApiError(409, "이미 보냈거나 보내지 않기로 한 편지예요.");
  await db()`UPDATE letters SET status = 'held' WHERE id = ${id} AND status = 'draft'`;
  return { status: "held" };
}

export async function send(user: SessionUser, id: string, opts: { softened?: string; riskAcknowledged?: boolean }) {
  const l = await loadOwn(user, id);
  if (l.status !== "draft") throw new ApiError(409, "이미 보냈거나 보내지 않기로 한 편지예요.");
  await requireTeamMember(user, l.team_id as string);
  if (l.risk_flag && !(RISK_POLICY.allowSendAfterAcknowledge && opts.riskAcknowledged)) {
    throw new ApiError(409, RISK_POLICY.guidanceTitle, { needsRiskAcknowledge: true, policy: RISK_POLICY });
  }
  const softened = (opts.softened ?? (l.softened as string | null) ?? "").trim();
  if (!softened) throw new ApiError(400, "보낼 순화본이 없어요.");

  // 발송 상한: 같은 받는 사람(팀 전체 포함)에게 짧은 시간에 여러 통 금지, 하루 상한
  const sql = db();
  const recent = await sql`
    SELECT count(*)::int AS n FROM letters
    WHERE sender_user_id = ${user.id} AND team_id = ${l.team_id} AND status = 'sent'
      AND recipient_user_id IS NOT DISTINCT FROM ${l.recipient_user_id}
      AND sent_at > now() - make_interval(mins => ${SEND_LIMITS.sameRecipientMinutes})`;
  if (recent[0].n > 0) throw new ApiError(429, `같은 사람에게는 ${SEND_LIMITS.sameRecipientMinutes}분에 한 통만 보낼 수 있어요.`);
  const today = await sql`SELECT count(*)::int AS n FROM letters WHERE sender_user_id = ${user.id} AND status = 'sent' AND sent_at > now() - interval '1 day'`;
  if (today[0].n >= SEND_LIMITS.perDay) throw new ApiError(429, `편지는 하루 ${SEND_LIMITS.perDay}통까지 보낼 수 있어요.`);

  const original = decrypt(getTokenEncryptionKey(), l.original_enc as string, aad(id));
  const warnings = checkSoftened(original, softened, { anonymous: l.anonymous as boolean, senderNames: await senderNames(user, l.team_id as string) });
  const updated = await sql`
    UPDATE letters SET status = 'sent', softened = ${softened}, check_warnings = ${JSON.stringify(warnings)}, sent_at = now()
    WHERE id = ${id} AND status = 'draft' RETURNING id`;
  if (!updated.length) throw new ApiError(409, "이미 보낸 편지예요.");

  // 받는 사람에게 카톡 알림(동의·알림 켜짐일 때만, 편지 내용은 넣지 않음). 알림 결과는 보낸 사람에게 알려 주지 않는다.
  const recipients = l.recipient_user_id
    ? [l.recipient_user_id as string]
    : (await sql`SELECT user_id FROM team_members WHERE team_id = ${l.team_id} AND user_id <> ${user.id}`).map((r) => r.user_id as string);
  for (const uid of recipients) {
    try {
      await sendKakaoToMe(uid, { title: "사이다에게서 편지가 도착했어요", body: "편지함에서 확인해 주세요.", linkPath: "/letters", kind: "letter", targetId: id });
    } catch {
      // 알림 실패가 편지 전달(웹 편지함)을 막지 않게 한다
    }
  }
  return { status: "sent" as const, toTeam: l.recipient_user_id === null };
}

// 받은 편지: 승인돼 보낸 순화본만. 익명이면 보낸 사람 정보를 아예 조회하지 않는다.
// 보낸 사람이 탈퇴했으면 sender_user_id가 비어 있다(순화본만 남김) — IS DISTINCT FROM으로 팀 전체 편지도 계속 보인다.
export async function inbox(user: SessionUser, teamId?: string) {
  const rows = await db()`
    SELECT l.id, l.softened, l.recipient_user_id IS NULL AS to_team, l.anonymous, l.sent_at, t.name AS team_name,
           CASE WHEN l.anonymous THEN NULL ELSE l.sender_user_id END AS sender_user_id,
           CASE WHEN l.anonymous THEN NULL ELSE (SELECT nickname FROM users WHERE id = l.sender_user_id) END AS sender_nickname
    FROM letters l
    JOIN teams t ON t.id = l.team_id
    JOIN team_members me ON me.team_id = l.team_id AND me.user_id = ${user.id}
    WHERE l.status = 'sent'
      AND (${teamId ?? null}::uuid IS NULL OR l.team_id = ${teamId ?? null})
      AND (l.recipient_user_id = ${user.id} OR (l.recipient_user_id IS NULL AND l.sender_user_id IS DISTINCT FROM ${user.id}))
    ORDER BY l.sent_at DESC LIMIT 100`;
  return rows.map((r) => ({
    id: r.id,
    softened: r.softened,
    toTeam: r.to_team,
    teamName: r.team_name,
    senderLabel: r.anonymous ? "익명" : r.sender_user_id === null ? "탈퇴한 팀원" : ((r.sender_nickname as string | null) ?? "이름 정보 없음"),
    sentAt: r.sent_at,
  }));
}

// 보낸 편지: 내가 쓴 것만(원문 포함, 읽음 정보 없음)
export async function sent(user: SessionUser, teamId?: string) {
  const rows = await db()`
    SELECT l.*, u.nickname AS recipient_nickname FROM letters l LEFT JOIN users u ON u.id = l.recipient_user_id
    WHERE l.sender_user_id = ${user.id} AND (${teamId ?? null}::uuid IS NULL OR l.team_id = ${teamId ?? null})
    ORDER BY l.created_at DESC LIMIT 100`;
  return rows.map((r) => {
    const v = view(r);
    return { id: v.id, original: v.original, softened: v.softened, recipientLabel: v.toTeam ? "팀 전체" : (v.recipientNickname ?? "이름 정보 없음"), anonymous: v.anonymous, status: v.status, sentAt: r.sent_at ?? null };
  });
}

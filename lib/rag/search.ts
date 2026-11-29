import "server-only";
import { getAiClient } from "@/lib/ai/client";
import { segmentMessages } from "@/lib/analysis/segments";
import { db } from "@/lib/db";
import { segmentSummary } from "@/lib/reminders/rules";
import { buildEmbeddingText, embeddingHash, RAG_CONFIG, toVectorLiteral } from "./docs";

// 기록 의미 검색(12단계, 선택). 무료 임베딩 모델(OpenRouter)을 쓰고, 팀 ID를 SQL에서 먼저 거른다.
// 대량 임베딩은 한 번에 30묶음까지만(무료 요청 한도). 같은 텍스트는 다시 임베딩하지 않는다.

export const embeddingModel = () => process.env.EMBEDDING_MODEL?.trim() || RAG_CONFIG.defaultModel;

export class EmbedError extends Error {}

// 임베딩 요청. 429는 다시 시도하지 않는다. 차원이 DB와 다르면 저장하지 않는다.
export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; tokens: number }> {
  const { client } = getAiClient();
  const vectors: number[][] = [];
  let tokens = 0;
  for (let i = 0; i < texts.length; i += RAG_CONFIG.batchSize) {
    const batch = texts.slice(i, i + RAG_CONFIG.batchSize);
    let r: { data: { embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    try {
      r = (await client.embeddings.create({ model: embeddingModel(), input: batch }, { signal: AbortSignal.timeout(60_000) })) as typeof r;
    } catch (e) {
      const status = (e as { status?: number }).status;
      throw new EmbedError(status === 429 ? "임베딩 호출 한도를 넘었어요(429)." : `임베딩 요청에 실패했어요${status ? `(HTTP ${status})` : ""}.`);
    }
    if (!r.data || r.data.length !== batch.length) throw new EmbedError("임베딩 결과 수가 입력 수와 달라요.");
    for (const d of r.data) {
      if (d.embedding?.length !== RAG_CONFIG.dimensions) throw new EmbedError(`임베딩 차원(${d.embedding?.length})이 DB(${RAG_CONFIG.dimensions})와 달라요. EMBEDDING_MODEL을 확인해 주세요.`);
      vectors.push(d.embedding);
    }
    tokens += r.usage?.prompt_tokens ?? 0;
  }
  return { vectors, tokens };
}

// 분석된 메시지로 대화 묶음 문서를 만들고, 아직 없는 것만 임베딩해 저장한다.
export async function indexTeamSegments(teamId: string, opts: { since?: Date } = {}): Promise<{ segments: number; created: number; skipped: number; deferred: number; tokens: number }> {
  const sql = db();
  const rows = await sql`
    SELECT id, sent_at, sender_name, content FROM chat_messages
    WHERE team_id = ${teamId} AND NOT is_system AND analyzed_at IS NOT NULL
      AND (${opts.since?.toISOString() ?? null}::timestamptz IS NULL OR analyzed_at >= ${opts.since?.toISOString() ?? null}::timestamptz)
    ORDER BY sent_at`;
  const segs = segmentMessages(rows.map((r) => ({ id: r.id as string, sentAt: new Date(r.sent_at as string).toISOString(), senderName: r.sender_name as string, content: r.content as string, isSystem: false })));
  const cands = await sql`SELECT kind, content, evidence_message_ids FROM extractions WHERE team_id = ${teamId}`;
  const model = embeddingModel();
  const docs = segs.map((s) => {
    const ids = new Set(s.messages.map((m) => m.id));
    const summary = segmentSummary(
      cands.filter((c) => (c.evidence_message_ids as string[]).some((e) => ids.has(e)))
        .map((c) => ({ kind: c.kind as string, text: String((c.content as Record<string, unknown>).summary ?? (c.content as Record<string, unknown>).content ?? (c.content as Record<string, unknown>).title ?? "") }))
        .filter((c) => c.text),
      s.messages[0].sentAt,
      s.messages[s.messages.length - 1].sentAt,
    );
    const text = buildEmbeddingText(summary, s.messages);
    return { s, summary, text, hash: embeddingHash(model, text) };
  });
  const existing = new Set((await sql`SELECT embedding_hash FROM segment_docs WHERE team_id = ${teamId}`).map((r) => r.embedding_hash as string));
  const fresh = docs.filter((d) => !existing.has(d.hash));
  const now = fresh.slice(0, RAG_CONFIG.maxDocsPerRun);
  if (!now.length) return { segments: segs.length, created: 0, skipped: docs.length, deferred: 0, tokens: 0 };
  const { vectors, tokens } = await embedTexts(now.map((d) => d.text));
  await sql.transaction(now.map((d, i) => sql`
    INSERT INTO segment_docs (team_id, message_ids, first_at, last_at, summary, embedding_text, embedding, embedding_model, embedding_hash)
    VALUES (${teamId}, ${d.s.messages.map((m) => m.id)}, ${d.s.messages[0].sentAt}, ${d.s.messages[d.s.messages.length - 1].sentAt},
            ${d.summary}, ${d.text}, ${toVectorLiteral(vectors[i])}::vector, ${model}, ${d.hash})
    ON CONFLICT (team_id, embedding_hash) DO NOTHING`));
  return { segments: segs.length, created: now.length, skipped: docs.length - fresh.length, deferred: fresh.length - now.length, tokens };
}

// 의미 검색: 팀 ID로 먼저 거른 뒤 코사인 유사도 상위 K개. 유사도는 정확도 확률이 아니다.
export async function semanticSearch(teamId: string, query: string, k = RAG_CONFIG.topK) {
  // 이 팀에 검색 문서가 없으면 질문을 임베딩하지 않는다(무료 요청 절약)
  const [{ n }] = await db()`SELECT count(*)::int AS n FROM segment_docs WHERE team_id = ${teamId} AND embedding_model = ${embeddingModel()}`;
  if (n === 0) return { tokens: 0, segments: [] as { segmentId: string; teamId: string; summary: string; firstAt: string; similarity: number; messageIds: string[] }[] };
  const { vectors, tokens } = await embedTexts([query]);
  const rows = await db()`
    SELECT id, summary, message_ids, to_char(first_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI') AS first_at,
           1 - (embedding <=> ${toVectorLiteral(vectors[0])}::vector) AS similarity, team_id
    FROM segment_docs
    WHERE team_id = ${teamId} AND embedding IS NOT NULL AND embedding_model = ${embeddingModel()}
    ORDER BY embedding <=> ${toVectorLiteral(vectors[0])}::vector
    LIMIT ${k}`;
  return {
    tokens,
    segments: rows.map((r) => ({ segmentId: r.id as string, teamId: r.team_id as string, summary: r.summary as string, firstAt: r.first_at as string, similarity: Math.round(Number(r.similarity) * 1000) / 1000, messageIds: r.message_ids as string[] })),
  };
}

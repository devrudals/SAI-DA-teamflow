// 의미 검색 문서 만들기(외부 패키지·server-only 없음, 테스트용으로 분리). 대화 묶음 1개 = 검색 문서 1개.
import { createHash } from "node:crypto";

// 12단계 설정. 모델은 EMBEDDING_MODEL 환경변수로 바꿀 수 있지만, DB 컬럼 차원(4096)과 같아야 한다.
export const RAG_CONFIG = {
  defaultModel: "nvidia/nemotron-3.5-embed-8b:free", // 첫 호출로 4096차원 확인
  dimensions: 4096,
  topK: 5, // 코사인 유사도 상위 5개(프롬프트 값)
  maxDocsPerRun: 30, // 한 번에 임베딩할 묶음 수(샘플 30묶음으로 시작)
  batchSize: 30, // 한 요청에 담는 입력 수
  maxTextChars: 800, // 묶음 요약 + 원문 일부
};

export type DocMsg = { senderName: string; content: string };

// 묶음 요약 + 원문 앞부분(보낸 이름: 내용)으로 검색용 텍스트를 만든다
export function buildEmbeddingText(summary: string, messages: DocMsg[], maxChars = RAG_CONFIG.maxTextChars): string {
  let text = `주제: ${summary}`;
  for (const m of messages) {
    const line = `\n${m.senderName}: ${m.content.replace(/\s+/g, " ").trim()}`;
    if (text.length + line.length > maxChars) break;
    text += line;
  }
  return text;
}

// 같은 모델·같은 텍스트면 다시 임베딩하지 않기 위한 해시
export const embeddingHash = (model: string, text: string) => createHash("sha256").update(`${model}\u0001${text}`).digest("hex");

// pgvector 입력 문자열 '[0.1,0.2,…]' (숫자만 들어가므로 파라미터로 넘겨도 안전)
export function toVectorLiteral(v: number[]): string {
  if (!v.every((x) => Number.isFinite(x))) throw new Error("벡터에 숫자가 아닌 값이 있어요");
  return `[${v.join(",")}]`;
}

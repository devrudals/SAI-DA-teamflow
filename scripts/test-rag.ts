// 12단계 순수 함수 테스트(임베딩 호출 없음). 사용법: npm run test:rag
import assert from "node:assert/strict";
import { buildEmbeddingText, embeddingHash, RAG_CONFIG, toVectorLiteral } from "../lib/rag/docs.ts";

const tests: [string, () => void][] = [];
const t = (n: string, f: () => void) => tests.push([n, f]);
t("설정: 4096차원(첫 호출로 확인), 상위 5개, 한 번에 30묶음", () => { assert.equal(RAG_CONFIG.dimensions, 4096); assert.equal(RAG_CONFIG.topK, 5); assert.equal(RAG_CONFIG.maxDocsPerRun, 30); });
t("검색 텍스트: 요약 + '이름: 내용', 줄바꿈·공백 정리", () => assert.equal(buildEmbeddingText("발표자 수", [{ senderName: "가", content: "두 명이\n좋아요" }]), "주제: 발표자 수\n가: 두 명이 좋아요"));
t("검색 텍스트는 800자를 넘지 않음", () => assert.ok(buildEmbeddingText("x", Array.from({ length: 100 }, () => ({ senderName: "가", content: "나".repeat(50) }))).length <= 800));
t("해시: 같은 모델·텍스트면 같고, 모델이 다르면 다름(다시 임베딩 판단)", () => {
  assert.equal(embeddingHash("m", "a"), embeddingHash("m", "a"));
  assert.notEqual(embeddingHash("m", "a"), embeddingHash("n", "a"));
});
t("벡터 문자열: 숫자만, NaN·무한대는 거부", () => {
  assert.equal(toVectorLiteral([0.5, -1]), "[0.5,-1]");
  assert.throws(() => toVectorLiteral([NaN]));
  assert.throws(() => toVectorLiteral([Infinity]));
});
let pass = 0;
for (const [n, f] of tests) { try { f(); pass++; console.log(`PASS  ${n}`); } catch (e) { console.log(`FAIL  ${n}: ${(e as Error).message}`); } }
console.log(`\n${pass}/${tests.length} 통과`);
process.exit(pass === tests.length ? 0 : 1);

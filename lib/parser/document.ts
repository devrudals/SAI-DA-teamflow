// 말한 사람이 없는 회의록·문서(TXT·MD) 읽기(설계 §5.2). 외부 패키지·server-only 없음(테스트용).
// 문단 단위: 빈 줄로 나뉜 덩어리 하나가 메시지 하나. MD 제목(#)은 그 아래 문단과 따로 한 덩어리.
// 보낸 사람은 없음(""), 시각은 문서 안 첫 날짜(없으면 올린 시각) 09:00 + 문단 순서(초) — 노선도에서 순서를 지키기 위함.
// 중복 키는 시각과 상관없이 (문단 원문, 같은 문단 순번)의 HMAC이라, 고친 문서를 다시 올려도 바뀌지 않은 문단은 거른다.
import type { ParseResult, ParsedMessage } from "./kakao.ts";
import { keyed } from "./kakao.ts";

const MAX_BLOCK = 1500;

function seoulYear(now: Date): number {
  return new Date(now.getTime() + 9 * 3600_000).getUTCFullYear();
}

// 문서 안 첫 날짜(머리 15줄 안): 2026-12-03, 2026.12.03, 2026년 12월 3일, 12월 3일
export function findDocDate(text: string, now: Date): string | null {
  const head = text.split(/\r?\n/).slice(0, 15).join("\n");
  const pad = (n: number) => String(n).padStart(2, "0");
  const ok = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && !Number.isNaN(new Date(Date.UTC(y, m - 1, d)).getTime()) && new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
  let r = head.match(/(20\d{2})\s*[-.년/]\s*(\d{1,2})\s*[-.월/]\s*(\d{1,2})/);
  if (r && ok(+r[1], +r[2], +r[3])) return `${r[1]}-${pad(+r[2])}-${pad(+r[3])}`;
  r = head.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (r) {
    const y = seoulYear(now);
    if (ok(y, +r[1], +r[2])) return `${y}-${pad(+r[1])}-${pad(+r[2])}`;
  }
  return null;
}

export function splitBlocks(text: string, markdown: boolean): { line: number; content: string }[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: { line: number; content: string }[] = [];
  let cur: string[] = [];
  let start = 0;
  const flush = () => {
    const c = cur.join("\n").trim();
    if (c) blocks.push({ line: start, content: c.slice(0, MAX_BLOCK) });
    cur = [];
  };
  lines.forEach((l, i) => {
    if (!l.trim()) return flush();
    if (markdown && /^#{1,6}\s/.test(l)) {
      flush();
      blocks.push({ line: i + 1, content: l.replace(/^#{1,6}\s+/, "").trim() });
      return;
    }
    if (!cur.length) start = i + 1;
    cur.push(l);
  });
  flush();
  return blocks;
}

export function parseDocument(text: string, opts: { hmacKey?: string; now: Date; markdown: boolean }): Omit<ParseResult, "fileHash"> {
  const blocks = splitBlocks(text, opts.markdown);
  const date = findDocDate(text, opts.now);
  const base = date ? new Date(`${date}T09:00:00+09:00`).getTime() : Math.floor(opts.now.getTime() / 1000) * 1000;
  const ordinals = new Map<string, number>();
  const messages: ParsedMessage[] = blocks.map((b, i) => {
    const n = ordinals.get(b.content) ?? 0;
    ordinals.set(b.content, n + 1);
    const at = new Date(base + i * 1000 + 9 * 3600_000).toISOString().slice(0, 19);
    return { sentAt: `${at}+09:00`, senderName: "", content: b.content, isSystem: false, dedupeKey: keyed(["doc", b.content, String(n)], opts.hmacKey) };
  });
  return { format: opts.markdown ? "document_md" : "document_txt", totalLines: blocks.length, messages, failures: [] };
}

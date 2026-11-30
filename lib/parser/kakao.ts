// 카카오톡 '대화 내보내기' 파서. 외부 패키지·server-only 없이(테스트 스크립트에서도 씀).
//
// 확인된 형식(7단계, 실제 내보내기 파일의 구조로 확인 — 내용은 보지 않음):
//   mac_csv: UTF-8(BOM 있음) CSV, 헤더 "Date,User,Message", 날짜 "YYYY-MM-DD HH:MM:SS"(24시간),
//            여러 줄 메시지는 큰따옴표로 감쌈, 날짜·보낸 사람이 비어 있는 안내 행이 있음
// 확인 안 된 형식(Windows·Android·iOS 카톡 TXT): 표본이 생길 때까지 추측해서 파싱하지 않는다(대기).
//   → 카톡 TXT처럼 보이면(머리말·날짜 줄·[이름] [오후 3:05] 줄) 이유를 알려 주고 저장하지 않는다.
// 리디자인 v2 P3: 말한 사람이 없는 회의록·문서(TXT·MD)는 문단 단위로 읽는다(lib/parser/document.ts).
// 중복 키: 원문의 HMAC-SHA256(서버 비밀값 DEDUPE_HMAC_KEY). 키가 없으면(테스트) SHA-256.
// 원칙: 형식을 알 수 없는 줄은 버리지 않고 해석 실패로 센다. 실패 정보에는 줄 번호와 이유만 담는다(내용 X).

import { createHash, createHmac } from "node:crypto";
import { parseDocument } from "./document.ts";

export type ParsedMessage = {
  sentAt: string; // ISO, Asia/Seoul(+09:00) — 내보낸 사람의 기기 시각으로 본다
  senderName: string; // 대화 속 이름 그대로("" 이면 시스템 메시지)
  content: string;
  isSystem: boolean;
  dedupeKey: string;
};

export type ParseFailure = { line: number; reason: string };

export type ParseFormat = "mac_csv" | "document_txt" | "document_md" | "kakao_txt" | "unknown";
export type ParseOptions = { hmacKey?: string; filename?: string; now?: Date };

export type ParseResult = {
  format: ParseFormat;
  fileHash: string; // 정규화한 파일 전체의 HMAC(같은 파일 판별용, 되돌릴 수 없는 값)
  totalLines: number; // CSV는 헤더를 뺀 행(레코드) 수, 그 밖에는 비어 있지 않은 줄 수
  messages: ParsedMessage[];
  failures: ParseFailure[];
};

export const MAX_RECORDS = 20_000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/;

// RFC 4180 CSV 읽기: 따옴표 안의 쉼표·줄바꿈·"" 이스케이프 처리. 각 레코드의 시작 줄 번호를 함께 돌려준다.
export function readCsv(text: string): { fields: string[]; line: number; unterminated?: boolean }[] {
  const out: { fields: string[]; line: number; unterminated?: boolean }[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let startLine = 1;
  let i = 0;
  const push = () => {
    fields.push(field);
    field = "";
  };
  const end = () => {
    push();
    out.push({ fields, line: startLine });
    fields = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
        continue;
      }
      if (c === '"') {
        inQuotes = false;
        i++;
        continue;
      }
      if (c === "\n") line++;
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") {
      inQuotes = true;
      i++;
    } else if (c === ",") {
      push();
      i++;
    } else if (c === "\r" && text[i + 1] === "\n") {
      i++;
    } else if (c === "\n") {
      end();
      line++;
      startLine = line;
      i++;
    } else {
      field += c;
      i++;
    }
  }
  if (inQuotes) {
    out.push({ fields: [...fields, field], line: startLine, unterminated: true });
  } else if (field !== "" || fields.length) {
    end();
  }
  return out;
}

function validDate(m: RegExpMatchArray): boolean {
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && h < 24 && mi < 60 && s < 60;
}

// 비밀값이 있으면 HMAC-SHA256, 없으면(테스트) SHA-256
export function keyed(parts: string[], hmacKey?: string): string {
  const data = parts.join("\u0001");
  return hmacKey ? createHmac("sha256", hmacKey).update(data).digest("hex") : createHash("sha256").update(data).digest("hex");
}

// 중복 제거 키: (보낸 시각(분), 보낸 사람, 원문, 같은 분·사람·내용 안에서의 순번)
export function dedupeKey(minute: string, sender: string, content: string, ordinal: number, hmacKey?: string): string {
  return keyed([minute, sender, content, String(ordinal)], hmacKey);
}

// 파일 전체 키: BOM·줄바꿈 차이는 같은 파일로 본다
export function fileKey(text: string, hmacKey?: string): string {
  return keyed(["file", text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim()], hmacKey);
}

function parseMacCsv(records: ReturnType<typeof readCsv>, hmacKey?: string): Omit<ParseResult, "fileHash"> {
  const messages: ParsedMessage[] = [];
  const failures: ParseFailure[] = [];
  const ordinals = new Map<string, number>();
  const data = records.slice(1);
  for (const r of data) {
    if (r.unterminated) {
      failures.push({ line: r.line, reason: "따옴표가 닫히지 않음" });
      continue;
    }
    if (r.fields.length !== 3) {
      failures.push({ line: r.line, reason: `열 개수가 3이 아님(${r.fields.length})` });
      continue;
    }
    const [date, user, content] = r.fields.map((f) => f.trim());
    if (!date) {
      failures.push({ line: r.line, reason: "날짜 없음" });
      continue;
    }
    const m = date.match(DATE_RE);
    if (!m || !validDate(m)) {
      failures.push({ line: r.line, reason: "날짜 형식이 다름" });
      continue;
    }
    if (!content) {
      failures.push({ line: r.line, reason: "내용 없음" });
      continue;
    }
    const minute = date.slice(0, 16);
    const k = `${minute}\u0001${user}\u0001${content}`;
    const n = ordinals.get(k) ?? 0;
    ordinals.set(k, n + 1);
    messages.push({
      sentAt: `${date.replace(" ", "T")}+09:00`,
      senderName: user,
      content,
      isSystem: user === "",
      dedupeKey: dedupeKey(minute, user, content, n, hmacKey),
    });
  }
  return { format: "mac_csv", totalLines: data.length, messages, failures };
}

// 휴대폰·윈도우 카톡 TXT처럼 보이는지(표본 확인 전이라 읽지는 않고 알아보기만 함)
const KAKAO_TXT_LINE = [
  /카카오톡 대화|님과 카카오톡|저장한 날짜\s?:/,
  /^-{3,}\s*\d{4}년\s*\d{1,2}월\s*\d{1,2}일/,
  /^\d{4}년\s*\d{1,2}월\s*\d{1,2}일\s*[월화수목금토일]요일\s*$/,
  /^\[[^\]]+\]\s*\[(오전|오후)\s*\d{1,2}:\d{2}\]/,
  /^\d{4}[.년]\s*\d{1,2}[.월]\s*\d{1,2}[.일]?\s*(오전|오후)\s*\d{1,2}:\d{2}\s*,/,
];
export function looksLikeKakaoTxt(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 60);
  const hits = lines.filter((l) => KAKAO_TXT_LINE.some((re) => re.test(l.trim()))).length;
  return hits >= 1 && (hits >= 3 || hits / Math.max(lines.length, 1) >= 0.2);
}

export function parseKakaoExport(input: string, opts: ParseOptions = {}): ParseResult {
  const text = input.replace(/^\uFEFF/, "");
  const fileHash = fileKey(text, opts.hmacKey);
  const firstLine = text.split(/\r?\n/, 1)[0]?.trim();
  if (firstLine === "Date,User,Message") return { ...parseMacCsv(readCsv(text), opts.hmacKey), fileHash };

  const nonEmpty = text.split(/\r?\n/).map((l, idx) => [l, idx + 1] as const).filter(([l]) => l.trim());
  const allFail = (format: ParseFormat, reason: string): ParseResult => ({
    format, fileHash, totalLines: nonEmpty.length, messages: [], failures: nonEmpty.map(([, line]) => ({ line, reason })),
  });
  // 휴대폰·윈도우 카톡 TXT: 표본 확인 전(대기) — 추측해서 읽지 않는다
  if (looksLikeKakaoTxt(text)) return allFail("kakao_txt", "휴대폰·윈도우 카톡 TXT(표본 확인 후 지원 예정)");
  // 말한 사람이 없는 회의록·문서(TXT·MD)
  const name = (opts.filename ?? "").toLowerCase();
  if (name.endsWith(".md") || name.endsWith(".txt")) {
    const doc = parseDocument(text, { hmacKey: opts.hmacKey, now: opts.now ?? new Date(), markdown: name.endsWith(".md") });
    return { ...doc, fileHash };
  }
  // 확인된 형식이 아님: 줄을 버리지 않고 모두 해석 실패로 센다.
  return allFail("unknown", "확인된 내보내기 형식이 아님");
}

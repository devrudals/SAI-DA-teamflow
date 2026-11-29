// 카카오톡 '대화 내보내기' 파서. 외부 패키지·server-only 없이(테스트 스크립트에서도 씀).
//
// 확인된 형식(7단계, 실제 내보내기 파일의 구조로 확인 — 내용은 보지 않음):
//   mac_csv: UTF-8(BOM 있음) CSV, 헤더 "Date,User,Message", 날짜 "YYYY-MM-DD HH:MM:SS"(24시간),
//            여러 줄 메시지는 큰따옴표로 감쌈, 날짜·보낸 사람이 비어 있는 안내 행이 있음
// 확인 안 된 형식(Windows·Android·iOS TXT, MD): 샘플이 생길 때까지 추측해서 파싱하지 않는다.
//   → 모든 줄을 "해석 실패(확인된 형식 아님)"로 센다.
// 원칙: 형식을 알 수 없는 줄은 버리지 않고 해석 실패로 센다. 실패 정보에는 줄 번호와 이유만 담는다(내용 X).

import { createHash } from "node:crypto";

export type ParsedMessage = {
  sentAt: string; // ISO, Asia/Seoul(+09:00) — 내보낸 사람의 기기 시각으로 본다
  senderName: string; // 대화 속 이름 그대로("" 이면 시스템 메시지)
  content: string;
  isSystem: boolean;
  dedupeKey: string;
};

export type ParseFailure = { line: number; reason: string };

export type ParseResult = {
  format: "mac_csv" | "unknown";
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

// 중복 제거 키: (보낸 시각(분), 보낸 사람, 내용, 같은 분·사람·내용 안에서의 순번)의 해시
export function dedupeKey(minute: string, sender: string, content: string, ordinal: number): string {
  return createHash("sha256").update([minute, sender, content, String(ordinal)].join("\u0001")).digest("hex");
}

function parseMacCsv(records: ReturnType<typeof readCsv>): ParseResult {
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
      dedupeKey: dedupeKey(minute, user, content, n),
    });
  }
  return { format: "mac_csv", totalLines: data.length, messages, failures };
}

export function parseKakaoExport(input: string): ParseResult {
  const text = input.replace(/^﻿/, "");
  const firstLine = text.split(/\r?\n/, 1)[0]?.trim();
  if (firstLine === "Date,User,Message") return parseMacCsv(readCsv(text));

  // 확인된 형식이 아님: 줄을 버리지 않고 모두 해석 실패로 센다.
  const failures: ParseFailure[] = [];
  text.split(/\r?\n/).forEach((l, idx) => {
    if (l.trim()) failures.push({ line: idx + 1, reason: "확인된 내보내기 형식이 아님" });
  });
  return { format: "unknown", totalLines: failures.length, messages: [], failures };
}

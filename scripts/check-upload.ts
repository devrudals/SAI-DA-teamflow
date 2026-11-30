// 7단계 업로드 통합 점검: 실제 API + DB로 겹치는 두 파일의 새 메시지 수, 거부 사례, 이름 연결, 분석 동의를 확인한다.
// 사용법: npm run dev 를 켠 뒤 `npm run check:upload`
// 테스트 사용자 2명(kakao_id 음수)과 API로 만든 테스트 팀을 끝나면 그 ID로만 지운다.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { createSessionToken } from "../lib/auth/session-token.ts";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);
const cookie = (uid: string) => `saida_session=${createSessionToken({ uid, exp: Math.floor(Date.now() / 1000) + 3600 }, env.SESSION_SECRET!)}`;

const results: { name: string; pass: boolean; detail: string }[] = [];
const check = (name: string, pass: boolean, detail = "") => results.push({ name, pass, detail });

type Body = { status: string; data: Record<string, unknown> | null; message: string };
async function api(method: string, path: string, c: string, body?: unknown | FormData): Promise<{ http: number; body: Body }> {
  const headers: Record<string, string> = { cookie: c };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  return { http: res.status, body: (await res.json()) as Body };
}
const form = (name: string, content: string | Uint8Array) => {
  const f = new FormData();
  f.append("file", new Blob([content as BlobPart]), name);
  return f;
};
const fx = (f: string) => readFileSync(`tests/fixtures/${f}`);
const counts = (d: Record<string, unknown> | null) => d && `${d.totalLines}/${d.newMessages}/${d.duplicates}/${d.parseFailures}`;

const [a] = await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, '테스트-업로더') RETURNING id`;
const [b] = await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, '테스트-외부인') RETURNING id`;
const ME = cookie(a.id as string);
const OUT = cookie(b.id as string);
let teamId: string | null = null;

try {
  const t = await api("POST", "/api/teams", ME, { name: "업로드 테스트 팀", startDate: "2026-11-01", endDate: "2026-12-12" });
  teamId = (t.body.data?.id as string) ?? null;
  check("팀 만들기 → 201, 만든 사람이 팀장", t.http === 201 && !!teamId);
  const list = await api("GET", "/api/teams", ME);
  const mine = (list.body.data?.items as { id: string; role: string; consent: { members: number; consented: number } }[]).find((x) => x.id === teamId);
  check("내 팀 목록에 팀장으로 있음, 동의 0/1", mine?.role === "leader" && mine.consent.members === 1 && mine.consent.consented === 0);

  // 겹치는 두 파일 (기대값: 전체/새/중복/실패)
  const up = async (label: string, file: string, expect: string) => {
    const r = await api("POST", `/api/teams/${teamId}/uploads`, ME, form(file, fx(file)));
    check(label, r.http === 201 && counts(r.body.data) === expect, `${r.http} 전체/새/중복/실패 = ${counts(r.body.data)} (기대 ${expect})`);
    return r;
  };
  const rA = await up("a 올리기: 15/14/0/1", "kakao-mac-a.csv", "15/14/0/1");
  check("동의 전에는 분석 불가 표시", rA.body.data?.analysisAllowed === false);
  check("해석 실패 정보는 줄 번호·이유만", JSON.stringify(rA.body.data?.failures) === JSON.stringify([{ line: 10, reason: "날짜 없음" }]));
  const rB = await up("b 올리기(겹침): 15/7/6/2", "kakao-mac-b.csv", "15/7/6/2");
  // 리디자인 v2: 같은 파일을 다시 건네면 파일 중복(409, 새 업로드 없음). 줄바꿈·BOM만 다른 것도 같은 파일
  const againB = await api("POST", `/api/teams/${teamId}/uploads`, ME, form("kakao-mac-b.csv", fx("kakao-mac-b.csv")));
  check("b 다시 → 409 이미 건넨 파일", againB.http === 409 && !!(againB.body.data as { duplicateFile?: unknown })?.duplicateFile, `${againB.http}`);
  const crlfA = await api("POST", `/api/teams/${teamId}/uploads`, ME, form("kakao-mac-a.csv", new TextDecoder().decode(fx("kakao-mac-a.csv")).replace(/\n/g, "\r\n")));
  check("a를 CRLF로 바꿔 다시 → 409(같은 파일)", crlfA.http === 409, `${crlfA.http}`);
  const [{ mk }] = await sql`SELECT count(*)::int AS mk FROM chat_messages WHERE team_id = ${teamId} AND dedupe_key ~ '^[0-9a-f]{64}$'`;
  check("중복 키는 HMAC(64자리 16진수)", mk === 21, `${mk}`);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM chat_messages WHERE team_id = ${teamId}`;
  check("팀 메시지 총 21개(14 + 7)", n === 21, `${n}`);
  const [{ s }] = await sql`SELECT count(*)::int AS s FROM chat_messages WHERE team_id = ${teamId} AND content = 'ㅋㅋ'`;
  check("같은 분·같은 사람·같은 내용 2개 모두 보존", s === 2, `${s}`);

  // 거부 사례 — 저장되지 않아야 함
  const [{ u0 }] = await sql`SELECT count(*)::int AS u0 FROM uploads WHERE team_id = ${teamId}`;
  const unk = await api("POST", `/api/teams/${teamId}/uploads`, ME, form("unknown-format.txt", fx("unknown-format.txt")));
  check("휴대폰·윈도우 카톡 TXT → 422(표본 확인 전 대기), 해석 실패 2", unk.http === 422 && unk.body.data?.parseFailures === 2 && unk.body.message.includes("휴대폰·윈도우"), `${unk.http} ${unk.body.message.slice(0, 30)}`);
  check("빈 파일 → 400", (await api("POST", `/api/teams/${teamId}/uploads`, ME, form("a.csv", ""))).http === 400);
  check("PDF → 415", (await api("POST", `/api/teams/${teamId}/uploads`, ME, form("a.pdf", "x"))).http === 415);
  check("UTF-8 아님 → 400", (await api("POST", `/api/teams/${teamId}/uploads`, ME, form("a.csv", new Uint8Array([0xff, 0xfe, 0x41, 0x00])))).http === 400);
  const big = "Date,User,Message\n" + Array.from({ length: 20_001 }, (_, i) => `2026-11-28 10:00:00,가,${i}`).join("\n");
  check("2만 행 초과 → 413", (await api("POST", `/api/teams/${teamId}/uploads`, ME, form("big.csv", big))).http === 413);
  check("헤더만 있는 CSV → 422", (await api("POST", `/api/teams/${teamId}/uploads`, ME, form("h.csv", "Date,User,Message\n"))).http === 422);
  const [{ u1 }] = await sql`SELECT count(*)::int AS u1 FROM uploads WHERE team_id = ${teamId}`;
  check("거부된 업로드는 저장 안 됨", u0 === u1, `업로드 ${u0} → ${u1}`);

  // 접근 제한
  const uploadId = rB.body.data?.uploadId as string;
  check("외부인 업로드 → 403", (await api("POST", `/api/teams/${teamId}/uploads`, OUT, form("a.csv", fx("kakao-mac-a.csv")))).http === 403);
  check("외부인 업로드 결과 조회 → 403", (await api("GET", `/api/uploads/${uploadId}`, OUT)).http === 403);
  check("없는 업로드 → 404", (await api("GET", `/api/uploads/${randomUUID()}`, ME)).http === 404);

  // 이름 연결: 처음엔 모두 미연결(추측하지 않음)
  const g = await api("GET", `/api/uploads/${uploadId}`, ME);
  const names = g.body.data?.chatNames as { name: string; memberId: string | null }[];
  check("대화 속 이름 5개, 모두 미연결", names?.length === 5 && names.every((x) => x.memberId === null), names?.map((x) => x.memberId ?? "미연결").join(","));
  check("외부인에게 연결 거부 → 400", (await api("POST", `/api/uploads/${uploadId}/mapping`, ME, { mappings: [{ chatName: "김하늘", memberId: b.id }] })).http === 400);
  check("같은 이름 두 번 → 400", (await api("POST", `/api/uploads/${uploadId}/mapping`, ME, { mappings: [{ chatName: "김하늘", memberId: null }, { chatName: "김하늘", memberId: a.id }] })).http === 400);
  const mp = await api("POST", `/api/uploads/${uploadId}/mapping`, ME, { mappings: [{ chatName: "김하늘", memberId: a.id }, { chatName: "박서준", memberId: null }] });
  const linked = await sql`SELECT count(*)::int AS n FROM chat_messages WHERE team_id = ${teamId} AND member_user_id = ${a.id}`;
  const [{ hn }] = await sql`SELECT count(*)::int AS hn FROM chat_messages WHERE team_id = ${teamId} AND sender_name = '김하늘'`;
  check("연결 저장: '김하늘' 메시지만 팀원에 연결", mp.http === 200 && linked[0].n === hn && hn > 0, `${linked[0].n}/${hn}`);
  const unlinked = await api("POST", `/api/uploads/${uploadId}/mapping`, ME, { mappings: [{ chatName: "김하늘", memberId: null }] });
  const [{ n2 }] = await sql`SELECT count(*)::int AS n2 FROM chat_messages WHERE team_id = ${teamId} AND member_user_id IS NOT NULL`;
  check("미연결로 되돌리기", unlinked.http === 200 && n2 === 0, `${n2}`);

  // 분석 동의 → 분석 가능
  await api("POST", `/api/teams/${teamId}/consent`, ME, { consent: true });
  const g2 = await api("GET", `/api/uploads/${uploadId}`, ME);
  check("전원 동의 후 분석 가능", g2.body.data?.analysisAllowed === true);
  await api("POST", `/api/teams/${teamId}/consent`, ME, { consent: false });
  check("동의 철회 후 다시 분석 불가", (await api("GET", `/api/uploads/${uploadId}`, ME)).body.data?.analysisAllowed === false);
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  if (teamId) await sql`DELETE FROM teams WHERE id = ${teamId}`;
  await sql`DELETE FROM users WHERE id = ANY(${[a.id, b.id]}) AND kakao_id < 0`;
  const [{ left }] = await sql`SELECT (SELECT count(*) FROM users WHERE id = ANY(${[a.id, b.id]})) + (SELECT count(*) FROM teams WHERE id = ${teamId ?? randomUUID()}) AS left`;
  check("테스트 데이터 정리", Number(left) === 0, `남은 행 ${left}`);
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} 통과`);
process.exit(failed.length ? 1 : 0);

// 리디자인 v2 P3 통합 점검(실제 AI 호출 없음, 저장해 둔 예시 응답 tests/fixtures/ai/extraction-v2-mac-a.json). B안 통합 P8부터 반영 규칙이 바뀜:
// 업로드(가리기·HMAC·파일 중복) → 동의 확인 → 주제 묶기 → 묶음 정리(주제·논의 흐름만 바로, 업무·결정은 반영 대기) → 팀장 승인 → 확인 필요 답하기(권한)
// → 항목 되돌리기 → 파일 되돌리기(AI가 바로 반영한 주제·논의만, 사람이 승인한 것은 그대로)
// → 실패한 묶음 다시 시도, 회의록(MD) 업로드, 브리핑. 사용법: npm run dev 를 켠 뒤 `npm run check:pipeline`. 테스트 데이터는 끝나면 ID로 지운다.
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
async function api(method: string, path: string, c: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const res = await fetch(BASE + path, { method, headers: { cookie: c, ...(body && !isForm ? { "content-type": "application/json" } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  return { http: res.status, body: (await res.json()) as Body };
}
const fx = (f: string) => readFileSync(`tests/fixtures/${f}`);
const form = (name: string, data: Buffer | string) => { const f = new FormData(); f.append("file", new Blob([typeof data === "string" ? data : new Uint8Array(data)]), name); return f; };
const newUser = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const fixture = JSON.parse(readFileSync("tests/fixtures/ai/extraction-v2-mac-a.json", "utf8"));
delete fixture._note;

const L = await newUser("테스트-하늘");   // 팀장, 파일 올림, 대화 속 '김하늘'
const M = await newUser("테스트-유나");   // 팀원, 대화 속 '최유나'
const O = await newUser("테스트-외부인");
const [team] = await sql`INSERT INTO teams (name, created_by) VALUES ('파이프라인 점검팀', ${L}) RETURNING id`;
const T = team.id as string;
await sql`INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES (${T}, ${L}, 'leader', now(), '{김하늘}'), (${T}, ${M}, 'member', NULL, '{최유나}')`;

try {
  // 1) 업로드: 메시지 15(시스템 1 포함), 'ㅋㅋ' 두 개 보존, 파일 중복
  const u1 = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("a.csv", fx("kakao-mac-a.csv")));
  const uploadId = u1.body.data?.uploadId as string;
  check("맥 CSV 업로드 → 201, 새 메시지 14", u1.http === 201 && u1.body.data?.newMessages === 14, `${u1.http} ${u1.body.message}`);
  const u2 = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("a.csv", fx("kakao-mac-a.csv")));
  check("같은 파일 다시 → 409, 새 업로드 없음", u2.http === 409 && (u2.body.data?.duplicateFile as { uploadId: string })?.uploadId === uploadId);

  // 2) 동의 전 주제 묶기 → 409, 외부인 → 403
  check("동의 전 주제 묶기 → 409", (await api("POST", `/api/uploads/${uploadId}/plan`, cookie(L))).http === 409);
  check("외부인 주제 묶기 → 403", (await api("POST", `/api/uploads/${uploadId}/plan`, cookie(O))).http === 403);
  await sql`UPDATE team_members SET consented_at = now() WHERE team_id = ${T} AND user_id = ${M}`;
  const plan = await api("POST", `/api/uploads/${uploadId}/plan`, cookie(L));
  check("주제 묶기 → 묶음 1개, 단계 organizing", plan.http === 200 && plan.body.data?.total === 1 && plan.body.data?.stage === "organizing", JSON.stringify(plan.body.data).slice(0, 120));

  // 3) 형식이 틀린 응답 → 그 묶음만 실패(이유와 함께), 다시 시도 → 대기
  const bad = await api("POST", "/api/dev/batch", cookie(L), { uploadId, response: "invalid" });
  check("형식 틀린 응답 → 묶음 실패 1, 이유 있음", bad.http === 200 && bad.body.data?.failed === 1 && ((bad.body.data?.failures as { reason: string }[])[0]?.reason ?? "").length > 0, JSON.stringify(bad.body.data?.failures));
  const [{ c0 }] = await sql`SELECT (SELECT count(*) FROM tasks WHERE team_id = ${T}) + (SELECT count(*) FROM decisions WHERE team_id = ${T}) AS c0`;
  check("실패한 묶음은 아무것도 반영 안 됨", Number(c0) === 0);
  const retry = await api("POST", `/api/uploads/${uploadId}/retry`, cookie(L));
  check("다시 시도 → 실패 0, 대기 1", retry.body.data?.failed === 0 && retry.body.data?.pending === 1);

  // 4) 예시 응답으로 정리 → 주제·논의 흐름만 바로 반영, 업무·결정은 반영 대기(P8)
  const ok = await api("POST", "/api/dev/batch", cookie(L), { uploadId, response: fixture });
  const s = ok.body.data?.summary as { topics: number; pending: number; checks: number; decisions: number; tasks: number };
  check("정리 → 단계 done, 반영 대기 업무 5·결정/쟁점 3", ok.body.data?.stage === "done" && s?.tasks === 5 && s?.decisions === 3 && s.pending === 8, JSON.stringify(s));
  const [{ topics }] = await sql`SELECT count(*)::int AS topics FROM topics WHERE team_id = ${T}`;
  check("새 주제 2개(서비스 이름·설문 준비)", topics === 2, `${topics}`);
  const [{ t0 }] = await sql`SELECT (SELECT count(*) FROM tasks WHERE team_id = ${T}) + (SELECT count(*) FROM decisions WHERE team_id = ${T}) AS t0`;
  check("승인 전에는 업무·결정 0개", Number(t0) === 0);
  const exs = await sql`SELECT id, kind, content FROM extractions WHERE team_id = ${T} AND status = 'pending' ORDER BY created_at`;
  const ex = (t: string) => exs.find((x) => (x.content as { title?: string }).title === t)!.content as Record<string, unknown>;
  check("'설문 문항 초안' 후보: 담당 하늘(본인 발언 → self), 주제 연결", ex("설문 문항 초안").assigneeUserId === L && ex("설문 문항 초안").assignedVia === "self" && !!ex("설문 문항 초안").topicId);
  check("'흐름 파트' 후보: 호칭(하늘님)뿐이라 담당 미정", ex("흐름 파트").assigneeUserId === null);
  check("'설문 초안 공유' 후보: 완료 근거가 애매 → 완료 아님(끝났는지 확인 필요 표시)", ex("설문 초안 공유").status !== "done" && ex("설문 초안 공유").doneVague === true);
  const [{ logs }] = await sql`SELECT count(*)::int AS logs FROM change_log WHERE upload_id = ${uploadId} AND actor_user_id IS NULL`;
  const [{ aiTask }] = await sql`SELECT count(*)::int AS "aiTask" FROM change_log WHERE upload_id = ${uploadId} AND actor_user_id IS NULL AND entity IN ('task', 'decision')`;
  check("바로 반영한 주제·논의만 change_log에(AI), 업무·결정은 없음", logs >= 4 && aiTask === 0, `${logs}/${aiTask}`);
  const masked = await api("GET", `/api/uploads/${uploadId}`, cookie(L));
  check("업로드 진행 조회: 단계·요약", (masked.body.data?.progress as { stage: string })?.stage === "done");

  // 5) 팀장이 모두 반영 → 빈칸은 확인 필요, 팀 현황에 '승인한 사람' 표시
  for (const e of exs) await api("POST", `/api/extractions/${e.id}/decide`, cookie(L), { decision: "approve" });
  const tasks = await sql`SELECT id, title, status, assignee_user_id FROM tasks WHERE team_id = ${T}`;
  const by = (t: string) => tasks.find((x) => x.title === t)!;
  check("반영 후 업무 5개, 담당 없는 '흐름 파트'는 확인 필요 상태", tasks.length === 5 && by("흐름 파트").status === "needs_check" && by("설문 초안 공유").status !== "done");
  const clar = await sql`SELECT id, task_id, field, reason, ask_in_chat FROM clarifications WHERE team_id = ${T} ORDER BY created_at`;
  check("확인 필요 생김(담당·마감), 대화 질문 5개 이하", clar.length >= 3 && clar.filter((c) => c.ask_in_chat).length <= 5, clar.map((c) => `${c.field}/${c.reason}`).join(","));
  const board = await api("GET", `/api/teams/${T}/board`, cookie(M));
  const bd = board.body.data as { topics: { title: string }[]; clarifications: unknown[]; tasks: { origin: string; editedBy: unknown; approvedBy?: { userId: string } | null }[]; pending: number };
  check("팀 현황: 주제 2, 확인 필요 목록, 승인한 사람 표시, 반영 대기 0", bd.topics.length === 2 && bd.clarifications.length === clar.length && bd.tasks.every((t) => t.approvedBy?.userId === L) && bd.pending === 0);

  // 6) 확인 필요 답하기 권한: 외부인 403, 아무 관계 없는 팀원 403(본인 자원은 가능), 올린 사람 가능
  const flowTask = await sql`SELECT id FROM tasks WHERE team_id = ${T} AND title = '흐름 파트'`;
  const qFlow = clar.find((c) => c.task_id === flowTask[0].id && c.field === "assignee")!;
  check("외부인 답 → 403", (await api("POST", `/api/clarifications/${qFlow.id}/answer`, cookie(O), { assigneeUserId: L })).http === 403);
  check("관계없는 팀원이 남을 담당으로 → 403", (await api("POST", `/api/clarifications/${qFlow.id}/answer`, cookie(M), { assigneeUserId: L })).http === 403);
  const ans = await api("POST", `/api/clarifications/${qFlow.id}/answer`, cookie(L), { assigneeUserId: M });
  check("올린 사람이 담당 지정 → 200", ans.http === 200, ans.body.message);
  const [ft] = await sql`SELECT assignee_user_id, assigned_by, assigned_via, edited_by FROM tasks WHERE id = ${flowTask[0].id}`;
  check("정한 사람(답한 사람) 기록, 담당자에게 개인 요청", ft.assignee_user_id === M && ft.assigned_by === L && ft.assigned_via === "answer" && ft.edited_by === L);
  const [{ nn }] = await sql`SELECT count(*)::int AS nn FROM nudges WHERE recipient_user_id = ${M} AND kind = 'assignment'`;
  check("assignment 개인 요청 1개(받는 사람만)", nn === 1);
  check("같은 질문 다시 → 409", (await api("POST", `/api/clarifications/${qFlow.id}/answer`, cookie(L), { assigneeUserId: L })).http === 409);

  // 7) 항목 되돌리기: 결정 숨김 → 다시 되돌리면 보임, 담당 변경 되돌리기는 담당자·팀장만
  const [dec] = await sql`SELECT id FROM decisions WHERE team_id = ${T} AND kind = 'decided'`;
  check("팀원이 결정 되돌리기 → 200", (await api("POST", `/api/teams/${T}/revert`, cookie(M), { entity: "decision", id: dec.id })).http === 200);
  const [d1] = await sql`SELECT reverted_at FROM decisions WHERE id = ${dec.id}`;
  check("되돌린 결정은 숨김(지우지 않음)", !!d1.reverted_at);
  await api("POST", `/api/teams/${T}/revert`, cookie(M), { entity: "decision", id: dec.id });
  const [d2] = await sql`SELECT reverted_at FROM decisions WHERE id = ${dec.id}`;
  check("되돌리기를 다시 되돌리면 다시 보임", d2.reverted_at === null);
  check("외부인 되돌리기 → 403", (await api("POST", `/api/teams/${T}/revert`, cookie(O), { entity: "decision", id: dec.id })).http === 403);

  // 8) 파일 되돌리기: AI가 바로 반영한 주제·논의만 숨기고, 사람이 승인한 업무·결정과 그 확인 필요는 그대로
  const rv = await api("POST", `/api/uploads/${uploadId}/revert`, cookie(M));
  const rr = rv.body.data as { reverted: number; skipped: number };
  check("파일 되돌리기 → 주제·논의 4개 숨김", rv.http === 200 && rr.reverted === 4, `${rv.body.message} ${JSON.stringify(rr)}`);
  const [{ left }] = await sql`SELECT count(*)::int AS left FROM tasks WHERE team_id = ${T} AND reverted_at IS NULL`;
  const [{ tl }] = await sql`SELECT count(*)::int AS tl FROM topics WHERE team_id = ${T} AND reverted_at IS NULL`;
  check("사람이 승인한 업무 5개는 남고 주제는 숨김", left === 5 && tl === 0, `${left}/${tl}`);
  const [{ open }] = await sql`SELECT count(*)::int AS open FROM clarifications WHERE upload_id = ${uploadId} AND status = 'open'`;
  check("승인하며 생긴 확인 필요는 남음(업무가 남으므로)", open === clar.length - 1, `${open}`);
  check("이미 되돌린 파일 다시 → 409", (await api("POST", `/api/uploads/${uploadId}/revert`, cookie(L))).http === 409);
  const again = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("a.csv", fx("kakao-mac-a.csv")));
  check("되돌린 파일을 다시 건네면 409 + '되돌렸어요' 안내", again.http === 409 && again.body.message.includes("되돌렸어요"));

  // 9) 회의록(MD): 말한 사람 없음, 민감 정보 가림, 이름 연결 목록에 빈 이름 없음
  const md = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("notes.md", fx("meeting-notes.md")));
  check("회의록 MD → 201, 형식 document_md, 가린 정보 1", md.http === 201 && md.body.data?.format === "document_md" && md.body.data?.masked === 1, `${md.http} ${md.body.message}`);
  const [{ ph }] = await sql`SELECT count(*)::int AS ph FROM chat_messages WHERE team_id = ${T} AND content LIKE '%[전화번호]%'`;
  const [{ raw }] = await sql`SELECT count(*)::int AS raw FROM chat_messages WHERE team_id = ${T} AND content LIKE '%010-0000-0000%'`;
  check("저장된 본문은 가린 글(원문 번호 없음)", ph === 1 && raw === 0);
  check("이름 연결 목록에 빈 이름 없음", !((md.body.data?.chatNames as { name: string }[]) ?? []).some((n) => n.name === ""));
  const txt = await api("POST", `/api/teams/${T}/uploads`, cookie(L), form("talk.txt", fx("unknown-format.txt")));
  check("휴대폰·윈도우 카톡 TXT → 422 대기 안내", txt.http === 422 && txt.body.message.includes("표본"));

  // 10) 브리핑: 바뀐 것 수는 본인 마지막 방문 이후
  await sql`UPDATE team_members SET last_seen_at = now() - interval '1 day' WHERE team_id = ${T} AND user_id = ${M}`;
  const br = await api("GET", `/api/teams/${T}/brief`, cookie(M));
  check("브리핑: 마지막 방문 이후 바뀐 것 > 0", br.http === 200 && (br.body.data?.changed as number) > 0, JSON.stringify(br.body.data));
} catch (e) {
  check("예상하지 못한 오류", false, (e as Error).message);
} finally {
  await sql`DELETE FROM teams WHERE id = ${T}`;
  await sql`DELETE FROM users WHERE id = ANY(${[L, M, O]}::uuid[]) AND kakao_id < 0`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE id = ANY(${[L, M, O]}::uuid[])`;
  check("테스트 데이터 정리", n === 0, `남은 사용자 ${n}`);
}
for (const r of results) console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
const passed = results.filter((r) => r.pass).length;
console.log(`\n${passed}/${results.length} 통과`);
process.exit(passed === results.length ? 0 : 1);

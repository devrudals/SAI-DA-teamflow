// 시연용 가상 팀 만들기/지우기(AI·카카오 호출 없음). 내 카카오 계정을 팀장으로, 가상 팀원 4명(kakao_id 음수, 로그인 불가)을 넣는다.
// public/demo/saida-demo-chat-1.csv·-2.csv·saida-demo-meeting.md를 이 팀에 건네면 모든 기능이 보이도록 맞춘 설정:
// - 대화 속 이름 연결: 김하늘 = 나, 박서준·이도윤·최유나 = 가상 팀원(미리 연결). 정민재는 일부러 연결하지 않음 → 처음 건넬 때 '처음 보는 이름' 칩
// - 분석 동의: 가상 팀원 4명은 동의, 나는 동의 전 → 처음 건넬 때 [나도 동의하기]
// - 팀 기간 2026-11-17~12-19, 팀 공지 1·전체 의견 요청 1, 나에게 온 편지 2통(익명 1·팀 전체 실명 1, 원문은 암호화)
// 사용법: node scripts/demo-team.ts            → 만들고 ID를 data/private/demo-team.json(git 제외)에 적음(값·이름 출력 없음)
//         node scripts/demo-team.ts --clean    → 그 파일의 ID로 팀·가상 팀원만 지움(내 계정·다른 팀은 그대로)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parseEnv } from "node:util";
import { neon } from "@neondatabase/serverless";
import { encrypt } from "../lib/crypto/aes.ts";

const STATE = "data/private/demo-team.json";
const env = parseEnv(readFileSync(".env.local", "utf8"));
const sql = neon(env.DATABASE_URL!);

if (process.argv.includes("--clean")) {
  if (!existsSync(STATE)) { console.log("지울 시연 팀 기록이 없어요."); process.exit(0); }
  const s = JSON.parse(readFileSync(STATE, "utf8")) as { teamId: string; fakeUsers: string[] };
  await sql`DELETE FROM teams WHERE id = ${s.teamId}`;
  await sql`DELETE FROM users WHERE id = ANY(${s.fakeUsers}::uuid[]) AND kakao_id < 0`;
  const [left] = await sql`SELECT (SELECT count(*) FROM teams WHERE id = ${s.teamId}) + (SELECT count(*) FROM users WHERE id = ANY(${s.fakeUsers}::uuid[])) AS n`;
  writeFileSync(STATE, JSON.stringify({ cleaned: new Date().toISOString() }));
  console.log(`시연 팀을 지웠어요(남은 행 ${left.n}개).`);
  process.exit(0);
}
if (existsSync(STATE) && JSON.parse(readFileSync(STATE, "utf8")).teamId) {
  console.log("이미 만든 시연 팀이 있어요. 다시 만들려면 먼저 --clean 으로 지워 주세요.");
  process.exit(1);
}

// 내 계정: 카카오로 로그인한 실제 계정(kakao_id 양수) 중 가장 최근에 로그인한 것
const mine = await sql`SELECT id FROM users WHERE kakao_id > 0 ORDER BY updated_at DESC`;
if (!mine.length) { console.log("카카오로 한 번 로그인한 뒤 다시 실행해 주세요."); process.exit(1); }
const me = mine[0].id as string;

const fake = async (n: string) => (await sql`INSERT INTO users (kakao_id, nickname) VALUES (${-Math.floor(Math.random() * 1e12) - 1}, ${n}) RETURNING id`)[0].id as string;
const seojun = await fake("박서준(가상)");
const doyun = await fake("이도윤(가상)");
const yuna = await fake("최유나(가상)");
const minjae = await fake("정민재(가상)");
const [team] = await sql`INSERT INTO teams (name, start_date, end_date, created_by) VALUES ('사이:다 시연 팀(가상)', '2026-11-17', '2026-12-19', ${me}) RETURNING id`;
const T = team.id as string;
await sql`
  INSERT INTO team_members (team_id, user_id, role, consented_at, aliases) VALUES
    (${T}, ${me}, 'leader', NULL, '{김하늘}'),
    (${T}, ${seojun}, 'leader', now(), '{박서준}'),
    (${T}, ${doyun}, 'member', now(), '{이도윤}'),
    (${T}, ${yuna}, 'member', now(), '{최유나}'),
    (${T}, ${minjae}, 'member', now(), '{}')`;
await sql`
  INSERT INTO notices (team_id, kind, title, body, created_by, created_at) VALUES
    (${T}, 'notice', '12월 1일 회의 안건', '설문 배포 채널 정하기, 발표자 정하기, 진행 상황 공유', ${seojun}, '2026-11-30T21:05:00+09:00'),
    (${T}, 'opinion_request', '전체 의견 요청: 발표자 수', '발표를 한 명이 할지 두 명이 나눌지 의견을 남겨 주세요.', ${yuna}, '2026-11-27T19:10:00+09:00')`;
// 나에게 온 편지 2통(받는 사람에게는 순화본만, 원문은 보낸 가상 팀원만 볼 수 있게 암호화)
const key = Buffer.from(env.TOKEN_ENCRYPTION_KEY!, "base64");
const letter = async (from: string, to: string | null, anonymous: boolean, original: string, softened: string, at: string) => {
  const id = randomUUID();
  await sql`
    INSERT INTO letters (id, team_id, sender_user_id, recipient_user_id, original_enc, softened, anonymous, status, sent_at, created_at)
    VALUES (${id}, ${T}, ${from}, ${to}, ${encrypt(key, original, `letter:${id}:original`)}, ${softened}, ${anonymous}, 'sent', ${at}, ${at})`;
};
await letter(doyun, me, true, "회의 때 말 좀 끝까지 듣고 넘어가 주세요. 매번 끊겨요.",
  "회의 때 의견을 내 주셔서 고마워요. 다만 제 발언이 끝나기 전에 다음 이야기로 넘어갈 때가 있어서, 제 생각을 다 전하지 못한 적이 있어요. 다음 회의부터는 한 사람이 말을 마칠 때까지 기다려 주시면 좋겠어요.", "2026-11-28T23:05:00+09:00");
await letter(yuna, null, false, "다들 단톡 답장 좀 빨리 해 주세요. 하루 지나서 답하면 일정 다 꼬여요.",
  "요즘 각자 바쁜 것 같아요. 마감이 가까운 업무가 몇 개 있으니, 단톡방 메시지에는 되도록 그날 안에 답해 주시면 일정 맞추기가 훨씬 수월할 것 같아요.", "2026-11-29T22:30:00+09:00");

writeFileSync(STATE, JSON.stringify({ teamId: T, fakeUsers: [seojun, doyun, yuna, minjae], createdAt: new Date().toISOString() }));
console.log("시연 팀을 만들었어요: 나(팀장) + 가상 팀원 4명, 팀 공지 1·전체 의견 요청 1, 나에게 온 편지 2통. 지우기: node scripts/demo-team.ts --clean");

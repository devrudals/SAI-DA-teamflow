// SESSION_SECRET, TOKEN_ENCRYPTION_KEY, CRON_SECRET, DEDUPE_HMAC_KEY 중 .env.local에 없는 것만 무작위로 만들어 끝에 추가한다.
// 이미 있는 값은 절대 덮어쓰지 않는다. 화면에는 추가한 변수 이름만 출력한다(값은 출력하지 않음).
// 사용법: npm run gen:secrets
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";

const FILE = ".env.local";
const SECRETS = [
  ["SESSION_SECRET", () => randomBytes(32).toString("base64url")], // 43자
  ["TOKEN_ENCRYPTION_KEY", () => randomBytes(32).toString("base64")], // 44자, AES-256-GCM 키
  ["CRON_SECRET", () => randomBytes(32).toString("base64url")], // 43자
  ["DEDUPE_HMAC_KEY", () => randomBytes(32).toString("base64url")], // 43자, 메시지 중복 키(바꾸지 말 것)
];

if (!existsSync(FILE)) writeFileSync(FILE, "", { mode: 0o600 });
const text = readFileSync(FILE, "utf8");
const env = parseEnv(text);
const added = [];
let out = text.length && !text.endsWith("\n") ? "\n" : "";
for (const [name, make] of SECRETS) {
  if (env[name] && env[name].trim() !== "") continue;
  if (new RegExp(`^\\s*${name}\\s*=`, "m").test(text)) {
    console.log(`${name}: 빈 줄이 이미 있어요. 그 줄을 지운 뒤 다시 실행해 주세요.`);
    continue;
  }
  out += `${name}=${make()}\n`;
  added.push(name);
}
if (added.length) appendFileSync(FILE, out);
chmodSync(FILE, 0o600);
console.log(added.length ? `추가함: ${added.join(", ")}` : "추가할 항목 없음(이미 모두 있음)");

// .env.local 점검: 각 변수의 설정 여부·형식을 true/false로만 보여 준다. 값은 절대 출력하지 않는다.
// 사용법: npm run check:env
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { parseEnv } from "node:util";
import { checkEnv, type Env } from "../lib/env-schema.ts";

const FILE = ".env.local";
let failed = false;
const line = (ok: boolean | null, text: string) => console.log(`${ok === null ? "  -  " : ok ? "true " : "false"}  ${text}`);

console.log(`[파일] ${FILE}`);
if (!existsSync(FILE)) {
  line(false, `${FILE}이 없어요. .env.example을 복사해 만들어 주세요.`);
  process.exit(1);
}
const env = parseEnv(readFileSync(FILE, "utf8")) as Env;

const git = (...args: string[]) => {
  try {
    execFileSync("git", args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const ignored = git("check-ignore", "-q", FILE);
const tracked = git("ls-files", "--error-unmatch", FILE);
line(ignored, ".gitignore에 들어 있음");
line(!tracked, "git이 추적하지 않음");
const mode = statSync(FILE).mode & 0o777;
line((mode & 0o077) === 0, `다른 사용자가 읽을 수 없음(권한 ${mode.toString(8)}${mode & 0o077 ? " → chmod 600 .env.local 권장" : ""})`);
const publicKeys = Object.keys(env).filter((k) => k.startsWith("NEXT_PUBLIC_"));
line(publicKeys.length === 0, `브라우저용 키(NEXT_PUBLIC_) 없음${publicKeys.length ? `: ${publicKeys.join(", ")}` : ""}`);
if (!ignored || tracked || publicKeys.length) failed = true;

let group = "";
for (const c of checkEnv(env)) {
  if (c.group !== group) {
    group = c.group;
    console.log(`\n[${group}]`);
  }
  if (!c.required && !c.set) {
    line(null, `${c.name.padEnd(22)} 필요 없음 (${c.desc})`);
    continue;
  }
  const ok = c.set && c.formatOk !== false;
  if (c.required && !ok) failed = true;
  const detail = !c.set ? "설정 안 됨" : c.formatOk ? "설정됨·형식 OK" : `설정됨·형식 확인 필요: ${c.reason}`;
  line(ok, `${c.name.padEnd(22)} ${detail}`);
}

const unknown = Object.keys(env).filter((k) => !checkEnv({}).some((c) => c.name === k));
if (unknown.length) console.log(`\n[참고] 목록에 없는 변수 이름: ${unknown.join(", ")}`);

console.log(failed ? "\n→ false 항목을 채우거나 고쳐 주세요." : "\n→ 모든 항목 true");
process.exit(failed ? 1 : 0);

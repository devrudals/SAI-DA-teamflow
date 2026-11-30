// 환경변수 목록과 형식 검사. 값은 절대 반환·출력하지 않고 설정 여부와 형식 결과만 돌려준다.
// lib/env.ts(서버)와 scripts/check-env.ts(점검 스크립트)가 함께 쓴다. 그래서 server-only·외부 패키지를 쓰지 않는다.
// 이 앱에는 브라우저용 키(NEXT_PUBLIC_)가 없다.

export type Env = Record<string, string | undefined>;

export type EnvVar = {
  name: string;
  group: "카카오" | "DB" | "AI" | "보안" | "앱";
  desc: string;
  required: (env: Env) => boolean;
  // 형식이 맞으면 null, 아니면 이유(값은 넣지 않는다)
  format?: (value: string, env: Env) => string | null;
};

export const KAKAO_CALLBACK_PATH = "/api/auth/kakao/callback";
export const DEV_PORT = 3000;
export const AI_PROVIDERS = ["openai", "openrouter"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

const always = () => true;
const provider = (env: Env) => env.AI_PROVIDER?.trim();

function asUrl(v: string): URL | null {
  try {
    return new URL(v);
  } catch {
    return null;
  }
}

function base64Bytes(v: string): number | null {
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(v)) return null;
  return Buffer.from(v.replace(/-/g, "+").replace(/_/g, "/"), "base64").length;
}

export const ENV_VARS: EnvVar[] = [
  {
    name: "KAKAO_REST_API_KEY",
    group: "카카오",
    desc: "[앱] > [플랫폼 키] > REST API 키",
    required: always,
    format: (v) => (/^[0-9a-f]{32}$/i.test(v) ? null : "REST API 키는 보통 32자리 16진수예요"),
  },
  {
    name: "KAKAO_CLIENT_SECRET",
    group: "카카오",
    desc: "REST API 키의 클라이언트 시크릿 코드",
    required: always,
    format: (v) => (v.length >= 16 && !/\s/.test(v) ? null : "너무 짧거나 공백이 있어요"),
  },
  {
    name: "KAKAO_REDIRECT_URI",
    group: "카카오",
    desc: `카카오에 등록한 리다이렉트 URI (경로 ${KAKAO_CALLBACK_PATH})`,
    required: always,
    format: (v, env) => {
      const u = asUrl(v);
      if (!u) return "URL 형식이 아니에요";
      if (u.pathname !== KAKAO_CALLBACK_PATH) return `경로가 ${KAKAO_CALLBACK_PATH}가 아니에요(끝 슬래시 포함 완전히 같아야 해요)`;
      const base = env.APP_BASE_URL ? asUrl(env.APP_BASE_URL) : null;
      if (base && base.origin !== u.origin) return "APP_BASE_URL과 주소(프로토콜·호스트·포트)가 달라요";
      if (u.hostname === "localhost" && u.port !== String(DEV_PORT)) return `localhost 포트가 ${DEV_PORT}이 아니에요(개발 서버는 ${DEV_PORT}으로 고정)`;
      return null;
    },
  },
  {
    name: "DATABASE_URL",
    group: "DB",
    desc: "Neon Connection String",
    required: always,
    format: (v) => {
      const u = asUrl(v);
      if (!u || !/^postgres(ql)?:$/.test(u.protocol)) return "postgresql://로 시작하는 연결 문자열이 아니에요";
      if (!u.username || !u.password || !u.hostname || u.pathname.length < 2) return "사용자·비밀번호·호스트·DB 이름 중 빠진 것이 있어요";
      if (u.searchParams.get("sslmode") !== "require" && u.searchParams.get("sslmode") !== "verify-full") return "sslmode=require가 없어요(Neon 기본값 확인)";
      return null;
    },
  },
  {
    name: "AI_PROVIDER",
    group: "AI",
    desc: "openai | openrouter",
    required: always,
    format: (v) => (AI_PROVIDERS.includes(v as AiProvider) ? null : "openai 또는 openrouter여야 해요"),
  },
  {
    name: "AI_MODEL",
    group: "AI",
    desc: "사용할 모델 ID",
    required: always,
    format: (v) => (/^\S+$/.test(v) ? null : "공백이 들어 있어요"),
  },
  {
    name: "OPENAI_API_KEY",
    group: "AI",
    desc: "AI_PROVIDER=openai일 때만 필요",
    required: (env) => provider(env) === "openai",
    format: (v) => (v.startsWith("sk-") ? null : "sk-로 시작하지 않아요"),
  },
  {
    name: "OPENROUTER_API_KEY",
    group: "AI",
    desc: "AI_PROVIDER=openrouter일 때만 필요",
    required: (env) => provider(env) === "openrouter",
    format: (v) => (v.startsWith("sk-or-") ? null : "sk-or-로 시작하지 않아요"),
  },
  {
    name: "EMBEDDING_MODEL",
    group: "AI",
    desc: "(선택) 의미 검색 임베딩 모델. 비우면 nvidia/nemotron-3.5-embed-8b:free(4096차원)",
    required: () => false,
    format: (v) => (/^\S+$/.test(v) ? null : "공백이 들어 있어요"),
  },
  {
    name: "SESSION_SECRET",
    group: "보안",
    desc: "로그인 세션 쿠키 서명용 무작위 값(32바이트 이상)",
    required: always,
    format: (v) => ((base64Bytes(v) ?? 0) >= 32 ? null : "32바이트 이상 무작위 값(base64url 43자 이상)이어야 해요"),
  },
  {
    name: "TOKEN_ENCRYPTION_KEY",
    group: "보안",
    desc: "카카오 토큰·편지 원문 암호화 키(AES-256-GCM, 정확히 32바이트 base64)",
    required: always,
    format: (v) => (base64Bytes(v) === 32 ? null : "base64로 정확히 32바이트(44자)여야 해요"),
  },
  {
    name: "CRON_SECRET",
    group: "보안",
    desc: "Vercel Cron 호출 확인용 무작위 값(16자 이상)",
    required: always,
    format: (v) => (v.length >= 16 && /^[A-Za-z0-9_-]+$/.test(v) ? null : "16자 이상, 영문·숫자·-·_만 쓸 수 있어요"),
  },
  {
    name: "DEDUPE_HMAC_KEY",
    group: "보안",
    desc: "대화 메시지 중복 키(원문의 HMAC-SHA256)용 무작위 값(32바이트 이상). 한 번 정하면 바꾸지 말 것",
    required: always,
    format: (v) => ((base64Bytes(v) ?? 0) >= 32 ? null : "32바이트 이상 무작위 값(base64url 43자 이상)이어야 해요"),
  },
  {
    name: "APP_BASE_URL",
    group: "앱",
    desc: "앱 주소(개발: http://localhost:3000, 배포: Vercel 주소)",
    required: always,
    format: (v) => {
      const u = asUrl(v);
      if (!u || !/^https?:$/.test(u.protocol)) return "http(s) URL이 아니에요";
      if (u.pathname !== "/" || v.endsWith("/")) return "끝 슬래시·경로 없이 주소만 써 주세요";
      if (u.hostname !== "localhost" && u.protocol !== "https:") return "배포 주소는 https여야 해요";
      return null;
    },
  },
];

export type EnvCheck = { name: string; group: EnvVar["group"]; desc: string; required: boolean; set: boolean; formatOk: boolean | null; reason: string | null };

const isSet = (v: string | undefined) => v !== undefined && v.trim() !== "";

export function checkEnv(env: Env): EnvCheck[] {
  return ENV_VARS.map((v) => {
    const raw = env[v.name];
    const set = isSet(raw);
    const reason = set && v.format ? v.format(raw!.trim(), env) : null;
    return {
      name: v.name,
      group: v.group,
      desc: v.desc,
      required: v.required(env),
      set,
      formatOk: set ? reason === null : null,
      reason,
    };
  });
}

// 필수인데 없거나 형식이 틀린 항목 이름
export function envProblems(env: Env): string[] {
  return checkEnv(env)
    .filter((c) => (c.required && !c.set) || c.formatOk === false)
    .map((c) => c.name);
}

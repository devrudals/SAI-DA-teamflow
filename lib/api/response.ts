import "server-only";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";

// 모든 API 응답 형식: { status, data, message }
// status: "ok"(성공) | "error"(실패). HTTP 상태 코드는 응답 코드로 따로 보낸다.

z.config(z.locales.ko());

export type ApiBody<T> = { status: "ok" | "error"; data: T | null; message: string };

export class ApiError extends Error {
  constructor(
    readonly httpStatus: number,
    message: string,
    readonly data: unknown = null,
  ) {
    super(message);
  }
}

export function ok<T>(data: T, message = "", httpStatus = 200) {
  return NextResponse.json<ApiBody<T>>({ status: "ok", data, message }, { status: httpStatus });
}

export function fail(httpStatus: number, message: string, data: unknown = null) {
  return NextResponse.json<ApiBody<unknown>>({ status: "error", data, message }, { status: httpStatus });
}

// 아직 연결하지 않은 기능. 성공처럼 보이지 않게 501로 돌려준다.
export function notImplemented(what: string, step: string) {
  return fail(501, `${what}은(는) 아직 연결되지 않았어요. (${step}에서 구현 예정)`);
}

export const notFound = (what: string) => new ApiError(404, `${what}을(를) 찾을 수 없어요.`);

// 라우트 핸들러를 감싸 예상한 오류(ApiError)는 그대로, 예상 못 한 오류는 내용 없이 500으로 바꾼다.
export function handle<Args extends unknown[]>(fn: (...args: Args) => Promise<Response>) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      // Next.js 내부 신호(빌드 중 "요청 때 실행" 판단 등)는 잡지 않고 다시 던진다.
      unstable_rethrow(e);
      if (e instanceof ApiError) return fail(e.httpStatus, e.message, e.data);
      // 요청 본문·인증 정보가 로그에 남지 않게 오류 이름만 기록한다.
      console.error("[api] 예상하지 못한 오류:", e instanceof Error ? e.name : typeof e);
      return fail(500, "서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.");
    }
  };
}

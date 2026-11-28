import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "./response";

const MAX_JSON_BYTES = 64 * 1024;

function issuesOf(error: z.ZodError) {
  return error.issues.map((i) => ({ path: i.path.join(".") || "(전체)", message: i.message }));
}

function invalid(error: z.ZodError, where: string): ApiError {
  return new ApiError(400, `${where} 값이 올바르지 않아요.`, { issues: issuesOf(error) });
}

export async function parseJson<S extends z.ZodType>(req: NextRequest, schema: S): Promise<z.infer<S>> {
  if (!req.headers.get("content-type")?.includes("application/json")) {
    throw new ApiError(415, "요청 본문은 JSON(application/json)이어야 해요.");
  }
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, "요청 본문이 너무 커요.");
  let body: unknown;
  try {
    body = text === "" ? undefined : JSON.parse(text);
  } catch {
    throw new ApiError(400, "요청 본문이 올바른 JSON이 아니에요.");
  }
  const r = schema.safeParse(body);
  if (!r.success) throw invalid(r.error, "요청 본문");
  return r.data;
}

export function parseQuery<S extends z.ZodType>(req: NextRequest, schema: S): z.infer<S> {
  const r = schema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!r.success) throw invalid(r.error, "쿼리");
  return r.data;
}

export function parseParams<S extends z.ZodType>(params: unknown, schema: S): z.infer<S> {
  const r = schema.safeParse(params);
  if (!r.success) throw invalid(r.error, "경로");
  return r.data;
}

import mongoose from "mongoose";
import { z } from "zod";
import { runWithUser } from "@/lib/auth/context";
import { getSessionUser } from "@/lib/auth/session";
import { connectDB } from "@/lib/db";
import { isValidDateString } from "@/lib/validation";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

/** Domain error that maps directly onto an HTTP error response. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function notFound(entity: string): ApiError {
  return new ApiError(404, "NOT_FOUND", `${entity}을(를) 찾을 수 없습니다.`);
}

export function errorResponse(status: number, code: string, message: string, details?: unknown): Response {
  const body: ApiErrorBody = { error: { code, message, ...(details === undefined ? {} : { details }) } };
  return Response.json(body, { status });
}

function zodErrorResponse(error: z.ZodError): Response {
  const issues = error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
  return errorResponse(400, "VALIDATION_ERROR", "요청 값이 올바르지 않습니다.", { issues });
}

/**
 * Connects to the DB, authenticates the session cookie and runs the handler as that user (every Goal / WeeklyPlan /
 * Task access inside it is limited to the user's own documents by the userScope model plugin). Without a valid
 * session it answers 401 before the handler (and so any parsing or DB write) runs. Every thrown error is converted
 * into the standard error body.
 */
export async function handle(request: Request, handler: () => Promise<Response>): Promise<Response> {
  try {
    await connectDB();
    const user = await getSessionUser(request);
    if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
    return await runWithUser(user.id, handler);
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error.status, error.code, error.message, error.details);
    if (error instanceof z.ZodError) return zodErrorResponse(error);
    if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
      return errorResponse(400, "VALIDATION_ERROR", error.message);
    }
    console.error(error);
    return errorResponse(500, "INTERNAL", "서버 오류가 발생했습니다.");
  }
}

export const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, "유효한 ObjectId 가 아닙니다.");

export const dateStringSchema = z
  .string()
  .refine(isValidDateString, "'YYYY-MM-DD' 형식의 유효한 날짜여야 합니다.");

export const titleSchema = z.string().trim().min(1, "title 은 비어 있을 수 없습니다.").max(200);

export const DELETE_MODES = ["cascade", "detach"] as const;

/**
 * Options for deleting a parent that still has children.
 * cascade: delete every child too. detach: move every child to the parent `targetId` before deleting.
 * Without mode the API keeps the P0 rule (409 when children exist).
 */
export const deleteOptionsSchema = z
  .object({ mode: z.enum(DELETE_MODES).optional(), targetId: objectIdSchema.optional() })
  .superRefine((query, ctx) => {
    if (query.mode === "detach" && query.targetId === undefined) {
      ctx.addIssue({ code: "custom", path: ["targetId"], message: "mode=detach 에는 targetId 가 필요합니다." });
    }
    if (query.mode !== "detach" && query.targetId !== undefined) {
      ctx.addIssue({ code: "custom", path: ["targetId"], message: "targetId 는 mode=detach 에서만 사용할 수 있습니다." });
    }
  });

export type DeleteOptions = z.infer<typeof deleteOptionsSchema>;

export function targetIsSelf(): ApiError {
  return new ApiError(400, "TARGET_IS_SELF", "삭제할 항목 자신을 이동 대상으로 지정할 수 없습니다.");
}

export function parseId(id: string): string {
  const result = objectIdSchema.safeParse(id);
  if (!result.success) throw new ApiError(400, "INVALID_ID", "유효하지 않은 ID 입니다.");
  return result.data;
}

export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "요청 본문이 올바른 JSON 이 아닙니다.");
  }
  return schema.parse(json);
}

export function parseQuery<T extends z.ZodType>(request: Request, schema: T): z.infer<T> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  return schema.parse(params);
}

/** Rejects PATCH bodies that contain no updatable field. */
export function nonEmptyPatch<T extends Record<string, unknown>>(value: T): boolean {
  return Object.values(value).some((field) => field !== undefined);
}

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

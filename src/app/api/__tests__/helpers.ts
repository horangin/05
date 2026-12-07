import { Types } from "mongoose";
import { withoutUserScope } from "@/lib/auth/context";
import { SESSION_COOKIE } from "@/lib/auth/cookies";
import { hashToken } from "@/lib/auth/session";
import { GoalModel } from "@/models/Goal";
import { SessionModel } from "@/models/Session";
import { TaskModel } from "@/models/Task";
import { UserModel } from "@/models/User";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { TaskStatus } from "@/types";

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;

export interface CallResult {
  status: number;
  // Response bodies are asserted structurally in tests.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

/** Test account with a fixed id and session token (recreated on demand because clearTestMongo wipes users). */
export interface TestUser {
  id: Types.ObjectId;
  githubId: number;
  username: string;
  token: string;
}

function testUser(hex: string, githubId: number, username: string): TestUser {
  return { id: new Types.ObjectId(hex), githubId, username, token: `test-session-token-${username}` };
}

/** Default owner of every seed and every call(). */
export const USER_A = testUser("65a000000000000000000001", 9001, "user-a");
export const USER_B = testUser("65b000000000000000000002", 9002, "user-b");

/** Makes sure the user and a valid (unexpired) session for its token exist. */
export async function ensureTestUser(user: TestUser): Promise<void> {
  await UserModel.updateOne(
    { _id: user.id },
    { $setOnInsert: { githubId: user.githubId, username: user.username, avatarUrl: "" } },
    { upsert: true },
  );
  await SessionModel.updateOne(
    { tokenHash: hashToken(user.token) },
    { $setOnInsert: { userId: user.id, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
    { upsert: true },
  );
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}`;
}

/**
 * Invokes a route handler directly with a real Request and returns status + parsed JSON body.
 * Authenticated as USER_A by default; `as` picks another test user, `as: null` sends no cookie and `cookie` sends a
 * raw Cookie header instead (no user is ensured then).
 */
export async function call(
  handler: Handler,
  options: {
    path?: string;
    method?: string;
    id?: string;
    body?: unknown;
    rawBody?: string;
    as?: TestUser | null;
    cookie?: string;
  } = {},
): Promise<CallResult> {
  const headers: Record<string, string> = {};
  const init: RequestInit = { method: options.method ?? "GET", headers };
  if (options.rawBody !== undefined || options.body !== undefined) {
    init.body = options.rawBody ?? JSON.stringify(options.body);
    headers["content-type"] = "application/json";
  }
  if (options.cookie !== undefined) {
    headers.cookie = options.cookie;
  } else if (options.as !== null) {
    const user = options.as ?? USER_A;
    await ensureTestUser(user);
    headers.cookie = sessionCookie(user.token);
  }
  const request = new Request(`http://localhost${options.path ?? "/"}`, init);
  const response = await handler(request, { params: Promise.resolve({ id: options.id ?? "" }) });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

// Seeds bypass the request scope on purpose and always write an explicit owner (default USER_A).

export async function seedGoal(year = 2026, title = "목표", owner: TestUser = USER_A) {
  return withoutUserScope(() => GoalModel.create({ title, year, userId: owner.id }));
}

export async function seedPlan(
  goalId: Types.ObjectId,
  startDate: string,
  endDate: string,
  title = "주간 계획",
  owner: TestUser = USER_A,
) {
  return withoutUserScope(() => WeeklyPlanModel.create({ goalId, title, startDate, endDate, userId: owner.id }));
}

export async function seedTask(
  weeklyPlanId: Types.ObjectId,
  dueDate: string,
  status: TaskStatus = "todo",
  title = "할 일",
  owner: TestUser = USER_A,
) {
  return withoutUserScope(() => TaskModel.create({ weeklyPlanId, title, dueDate, status, userId: owner.id }));
}

export const MISSING_ID = "64b000000000000000000000";

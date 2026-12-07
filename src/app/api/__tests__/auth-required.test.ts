import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { hashToken } from "@/lib/auth/session";
import { GoalModel } from "@/models/Goal";
import { SessionModel } from "@/models/Session";
import { TaskModel } from "@/models/Task";
import { UserModel } from "@/models/User";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { MISSING_ID, USER_A, call, ensureTestUser, seedGoal, seedPlan, seedTask, sessionCookie } from "./helpers";

type Handler = Parameters<typeof call>[0];

const API_DIR = fileURLToPath(new URL("..", import.meta.url));
const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/** Every route.ts under src/app/api (discovered from disk, so a newly added route is covered automatically). */
function findRouteFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "__tests__") return [];
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return findRouteFiles(full);
    return entry.name === "route.ts" ? [full] : [];
  });
}

const routeFiles = findRouteFiles(API_DIR);
const endpoints: { name: string; handler: Handler }[] = [];
for (const file of routeFiles) {
  const mod = (await import(/* @vite-ignore */ file)) as Record<string, unknown>;
  const route = `/api/${relative(API_DIR, file).split(sep).slice(0, -1).join("/")}`;
  for (const method of HTTP_METHODS) {
    if (typeof mod[method] === "function") endpoints.push({ name: `${method} ${route}`, handler: mod[method] as Handler });
  }
}

beforeAll(async () => {
  await startTestMongo();
  await SessionModel.syncIndexes();
});
afterEach(clearTestMongo);
afterAll(stopTestMongo);

async function seedData() {
  const g = await seedGoal(2026, "A 목표");
  const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
  await seedTask(p._id, "2026-01-06");
}

async function dump() {
  return withoutUserScope(async () => ({
    goals: await GoalModel.find().sort({ _id: 1 }).lean(),
    plans: await WeeklyPlanModel.find().sort({ _id: 1 }).lean(),
    tasks: await TaskModel.find().sort({ _id: 1 }).lean(),
  }));
}

/** Request body that would be a valid write for most data routes, so a missing auth check would show up as a change. */
const WRITE_BODY = { title: "침입", year: 2026, target: "next-week", date: "2026-01-06", status: "done" };

const BAD_CREDENTIALS: [string, () => Promise<string | undefined>][] = [
  ["no cookie", async () => undefined],
  [
    "expired session",
    async () => {
      await ensureTestUser(USER_A);
      const token = "expired-session-token";
      await SessionModel.create({ userId: USER_A.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() - 1000) });
      return sessionCookie(token);
    },
  ],
  [
    "deleted session (logged out)",
    async () => {
      await ensureTestUser(USER_A);
      await SessionModel.deleteOne({ tokenHash: hashToken(USER_A.token) });
      return sessionCookie(USER_A.token);
    },
  ],
  [
    "tampered token",
    async () => {
      await ensureTestUser(USER_A);
      return sessionCookie(`${USER_A.token.slice(0, -1)}X`);
    },
  ],
  [
    "token hash instead of token",
    async () => {
      await ensureTestUser(USER_A);
      return sessionCookie(hashToken(USER_A.token));
    },
  ],
  [
    "session of a deleted user",
    async () => {
      await ensureTestUser(USER_A);
      await UserModel.deleteOne({ _id: USER_A.id });
      return sessionCookie(USER_A.token);
    },
  ],
];

describe("route discovery", () => {
  it("finds every data route file", () => {
    const names = endpoints.map((endpoint) => endpoint.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "GET /api/goals",
        "POST /api/goals",
        "GET /api/goals/[id]",
        "PATCH /api/goals/[id]",
        "DELETE /api/goals/[id]",
        "GET /api/weekly-plans",
        "POST /api/weekly-plans",
        "GET /api/weekly-plans/[id]",
        "PATCH /api/weekly-plans/[id]",
        "DELETE /api/weekly-plans/[id]",
        "GET /api/tasks",
        "POST /api/tasks",
        "GET /api/tasks/[id]",
        "PATCH /api/tasks/[id]",
        "DELETE /api/tasks/[id]",
        "PATCH /api/tasks/[id]/status",
        "POST /api/tasks/carry-over",
        "GET /api/dashboard",
        "GET /api/auth/me",
      ]),
    );
  });
});

describe.each(endpoints)("$name", ({ handler }) => {
  it.each(BAD_CREDENTIALS)("%s => 401 UNAUTHORIZED, DB unchanged", async (_name, credentials) => {
    await seedData();
    const cookie = await credentials();
    const before = await dump();
    const res = await call(handler, {
      method: "POST",
      id: MISSING_ID,
      path: "/api/x?mode=cascade",
      body: WRITE_BODY,
      ...(cookie === undefined ? { as: null } : { cookie }),
    });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect(typeof res.body.error.message).toBe("string");
    expect(await dump()).toEqual(before);
  });

  it("with a valid session the request reaches the handler (not 401)", async () => {
    await seedData();
    const res = await call(handler, { method: "POST", id: MISSING_ID, path: "/api/x", body: WRITE_BODY });
    expect(res.status).not.toBe(401);
  });
});

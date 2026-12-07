import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it, vi } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { GoalModel } from "@/models/Goal";
import * as goals from "../goals/route";
import * as goal from "../goals/[id]/route";
import { MISSING_ID, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(async () => {
  vi.restoreAllMocks();
  await clearTestMongo();
});
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

describe("POST /api/goals", () => {
  it("creates a goal => 201 with empty progress", async () => {
    const res = await call(goals.POST, { method: "POST", body: { title: "운동", year: 2026 } });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: "운동",
      year: 2026,
      progress: { done: 0, total: 0, percent: null, empty: true },
    });
    expect(res.body.id).toMatch(/^[0-9a-f]{24}$/);
    expect(await GoalModel.countDocuments()).toBe(1);
  });

  it.each([
    ["missing year", { title: "x" }],
    ["empty title", { title: "  ", year: 2026 }],
    ["non-integer year", { title: "x", year: 2026.5 }],
    ["string year", { title: "x", year: "2026" }],
    ["unknown field", { title: "x", year: 2026, extra: 1 }],
  ])("rejects %s => 400 VALIDATION_ERROR, nothing created", async (_name, body) => {
    const res = await call(goals.POST, { method: "POST", body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(typeof res.body.error.message).toBe("string");
    expect(await GoalModel.countDocuments()).toBe(0);
  });

  it("rejects malformed JSON => 400 INVALID_JSON", async () => {
    const res = await call(goals.POST, { method: "POST", rawBody: "{not json" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_JSON");
  });
});

describe("GET /api/goals", () => {
  it("filters by year and sums progress over all weekly plans (1/2 + 2/2 => 3/4 = 75)", async () => {
    const g = await seedGoal(2026, "A");
    await seedGoal(2025, "other year");
    const p1 = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const p2 = await seedPlan(g._id, "2026-01-12", "2026-01-18");
    await seedTask(p1._id, "2026-01-06", "done");
    await seedTask(p1._id, "2026-01-07", "todo");
    await seedTask(p2._id, "2026-01-13", "done");
    await seedTask(p2._id, "2026-01-14", "done");

    const res = await call(goals.GET, { path: "/api/goals?year=2026" });
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ title: "A", year: 2026 });
    expect(res.body[0].progress).toEqual({ done: 3, total: 4, percent: 75, empty: false });
  });

  it("weights by task count rather than averaging plan percentages", async () => {
    const g = await seedGoal();
    const p1 = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const p2 = await seedPlan(g._id, "2026-01-12", "2026-01-18");
    await seedTask(p1._id, "2026-01-06", "done"); // 1/1
    for (const d of ["2026-01-13", "2026-01-14", "2026-01-15"]) await seedTask(p2._id, d); // 0/3
    const res = await call(goals.GET, { path: "/api/goals?year=2026" });
    expect(res.body[0].progress.percent).toBe(25);
  });

  it("counts carried_over in total but not done", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    await seedTask(p._id, "2026-01-06", "done");
    await seedTask(p._id, "2026-01-07", "carried_over");
    const res = await call(goals.GET, { path: "/api/goals?year=2026" });
    expect(res.body[0].progress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
  });

  it("returns all goals without a year filter", async () => {
    await seedGoal(2025);
    await seedGoal(2026);
    const res = await call(goals.GET, { path: "/api/goals" });
    expect(res.body.map((g: { year: number }) => g.year)).toEqual([2025, 2026]);
  });

  it("rejects a bad year query => 400", async () => {
    const res = await call(goals.GET, { path: "/api/goals?year=abc" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("GET/PATCH /api/goals/:id", () => {
  it("returns one goal with progress", async () => {
    const g = await seedGoal();
    const res = await call(goal.GET, { id: g._id.toString() });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(g._id.toString());
    expect(res.body.progress.empty).toBe(true);
  });

  it("updates title and year", async () => {
    const g = await seedGoal(2026, "old");
    const res = await call(goal.PATCH, { method: "PATCH", id: g._id.toString(), body: { title: "new", year: 2027 } });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: "new", year: 2027 });
    expect(await GoalModel.findById(g._id).lean()).toMatchObject({ title: "new", year: 2027 });
  });

  it("rejects an invalid body => 400 and leaves the document unchanged", async () => {
    const g = await seedGoal(2026, "old");
    for (const body of [{ year: "x" }, {}, { title: "" }]) {
      const res = await call(goal.PATCH, { method: "PATCH", id: g._id.toString(), body });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await GoalModel.findById(g._id).lean()).toMatchObject({ title: "old", year: 2026 });
  });

  it("invalid ObjectId => 400 INVALID_ID (not 500)", async () => {
    for (const handler of [goal.GET, goal.PATCH, goal.DELETE]) {
      const res = await call(handler, { method: "PATCH", id: "not-an-id", body: { title: "x" } });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("INVALID_ID");
    }
  });

  it("unknown id => 404 NOT_FOUND", async () => {
    expect((await call(goal.GET, { id: MISSING_ID })).body.error.code).toBe("NOT_FOUND");
    const res = await call(goal.PATCH, { method: "PATCH", id: MISSING_ID, body: { title: "x" } });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });
});

describe("DELETE /api/goals/:id", () => {
  it("returns 409 HAS_WEEKLY_PLANS with a message and keeps the goal when plans exist", async () => {
    const g = await seedGoal();
    await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const res = await call(goal.DELETE, { method: "DELETE", id: g._id.toString() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HAS_WEEKLY_PLANS");
    expect(res.body.error.message).toContain("주간 계획");
    expect(await GoalModel.exists({ _id: g._id })).not.toBeNull();
  });

  it("returns 204 and deletes when no plans exist", async () => {
    const g = await seedGoal();
    const res = await call(goal.DELETE, { method: "DELETE", id: g._id.toString() });
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(await GoalModel.exists({ _id: g._id })).toBeNull();
  });

  it("unknown id => 404", async () => {
    expect((await call(goal.DELETE, { method: "DELETE", id: MISSING_ID })).status).toBe(404);
  });
});

describe("unexpected errors", () => {
  it("become 500 INTERNAL without leaking internals", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(GoalModel, "find").mockImplementation(() => {
      throw new Error("secret connection string");
    });
    const res = await call(goals.GET, { path: "/api/goals" });
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: "INTERNAL", message: expect.any(String) } });
    expect(JSON.stringify(res.body)).not.toContain("secret");
  });
});

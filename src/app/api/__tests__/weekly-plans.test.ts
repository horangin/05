import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import * as plans from "../weekly-plans/route";
import * as plan from "../weekly-plans/[id]/route";
import { MISSING_ID, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(clearTestMongo);
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

describe("POST /api/weekly-plans", () => {
  it("creates a plan => 201", async () => {
    const g = await seedGoal();
    const body = { goalId: g._id.toString(), title: "1주차", startDate: "2026-01-05", endDate: "2026-01-11" };
    const res = await call(plans.POST, { method: "POST", body });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ...body, progress: { empty: true } });
  });

  it("accepts a single-day plan (start === end)", async () => {
    const g = await seedGoal();
    const body = { goalId: g._id.toString(), title: "하루", startDate: "2026-01-05", endDate: "2026-01-05" };
    expect((await call(plans.POST, { method: "POST", body })).status).toBe(201);
  });

  it("unknown goalId => 404, nothing created", async () => {
    const body = { goalId: MISSING_ID, title: "x", startDate: "2026-01-05", endDate: "2026-01-11" };
    const res = await call(plans.POST, { method: "POST", body });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(await WeeklyPlanModel.countDocuments()).toBe(0);
  });

  it("startDate > endDate => 400 INVALID_DATE_RANGE, nothing created", async () => {
    const g = await seedGoal();
    const body = { goalId: g._id.toString(), title: "x", startDate: "2026-01-11", endDate: "2026-01-05" };
    const res = await call(plans.POST, { method: "POST", body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_DATE_RANGE");
    expect(await WeeklyPlanModel.countDocuments()).toBe(0);
  });

  it.each([
    ["invalid date", { startDate: "2026-02-30", endDate: "2026-03-01" }],
    ["bad goalId", { goalId: "xyz" }],
    ["missing title", { title: undefined }],
  ])("%s => 400 VALIDATION_ERROR, nothing created", async (_name, patch) => {
    const g = await seedGoal();
    const body = { goalId: g._id.toString(), title: "x", startDate: "2026-01-05", endDate: "2026-01-11", ...patch };
    const res = await call(plans.POST, { method: "POST", body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(await WeeklyPlanModel.countDocuments()).toBe(0);
  });
});

describe("GET /api/weekly-plans", () => {
  it("filters by goalId and overlapping period, with progress", async () => {
    const g = await seedGoal();
    const other = await seedGoal();
    const w1 = await seedPlan(g._id, "2026-01-05", "2026-01-11", "w1");
    await seedPlan(g._id, "2026-01-12", "2026-01-18", "w2");
    await seedPlan(g._id, "2026-01-19", "2026-01-25", "w3");
    await seedPlan(other._id, "2026-01-05", "2026-01-11", "other");
    await seedTask(w1._id, "2026-01-06", "done");
    await seedTask(w1._id, "2026-01-07", "todo");

    const res = await call(plans.GET, { path: `/api/weekly-plans?goalId=${g._id}&from=2026-01-10&to=2026-01-12` });
    expect(res.status).toBe(200);
    expect(res.body.map((p: { title: string }) => p.title)).toEqual(["w1", "w2"]);
    expect(res.body[0].progress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect(res.body[1].progress.empty).toBe(true);

    const byGoal = await call(plans.GET, { path: `/api/weekly-plans?goalId=${other._id}` });
    expect(byGoal.body.map((p: { title: string }) => p.title)).toEqual(["other"]);

    const fromOnly = await call(plans.GET, { path: "/api/weekly-plans?from=2026-01-19" });
    expect(fromOnly.body.map((p: { title: string }) => p.title)).toEqual(["w3"]);
  });

  it.each(["goalId=bad", "from=2026-13-01", "from=2026-01-10&to=2026-01-01"])("rejects %s => 400", async (qs) => {
    const res = await call(plans.GET, { path: `/api/weekly-plans?${qs}` });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("PATCH /api/weekly-plans/:id", () => {
  it("updates title, period and goalId", async () => {
    const g = await seedGoal();
    const g2 = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    await seedTask(p._id, "2026-01-06");
    const body = { title: "변경", startDate: "2026-01-06", endDate: "2026-01-12", goalId: g2._id.toString() };
    const res = await call(plan.PATCH, { method: "PATCH", id: p._id.toString(), body });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject(body);
    expect(res.body.progress.total).toBe(1);
  });

  it("period that strands tasks => 409 OUT_OF_RANGE_TASKS with task ids, nothing saved", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11", "orig");
    const early = await seedTask(p._id, "2026-01-05");
    const late = await seedTask(p._id, "2026-01-11");
    await seedTask(p._id, "2026-01-08");

    const body = { title: "changed", startDate: "2026-01-06", endDate: "2026-01-10" };
    const res = await call(plan.PATCH, { method: "PATCH", id: p._id.toString(), body });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("OUT_OF_RANGE_TASKS");
    expect([...res.body.error.details.taskIds].sort()).toEqual([early._id.toString(), late._id.toString()].sort());
    expect(await WeeklyPlanModel.findById(p._id).lean()).toMatchObject({
      title: "orig",
      startDate: "2026-01-05",
      endDate: "2026-01-11",
    });
  });

  it("changing only endDate before startDate => 400 INVALID_DATE_RANGE", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const res = await call(plan.PATCH, { method: "PATCH", id: p._id.toString(), body: { endDate: "2026-01-01" } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("INVALID_DATE_RANGE");
    expect((await WeeklyPlanModel.findById(p._id).lean())?.endDate).toBe("2026-01-11");
  });

  it("unknown new goalId => 404, nothing saved", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const res = await call(plan.PATCH, { method: "PATCH", id: p._id.toString(), body: { goalId: MISSING_ID } });
    expect(res.status).toBe(404);
    expect((await WeeklyPlanModel.findById(p._id).lean())?.goalId.toString()).toBe(g._id.toString());
  });

  it("invalid id => 400, unknown id => 404", async () => {
    expect((await call(plan.PATCH, { method: "PATCH", id: "1", body: { title: "x" } })).status).toBe(400);
    expect((await call(plan.PATCH, { method: "PATCH", id: MISSING_ID, body: { title: "x" } })).status).toBe(404);
    expect((await call(plan.GET, { id: MISSING_ID })).status).toBe(404);
  });
});

describe("DELETE /api/weekly-plans/:id", () => {
  it("returns 409 HAS_TASKS and keeps the plan when tasks exist", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    await seedTask(p._id, "2026-01-06");
    const res = await call(plan.DELETE, { method: "DELETE", id: p._id.toString() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HAS_TASKS");
    expect(res.body.error.message).toContain("할 일");
    expect(await WeeklyPlanModel.exists({ _id: p._id })).not.toBeNull();
  });

  it("returns 204 when the plan has no tasks", async () => {
    const g = await seedGoal();
    const p = await seedPlan(g._id, "2026-01-05", "2026-01-11");
    const res = await call(plan.DELETE, { method: "DELETE", id: p._id.toString() });
    expect(res.status).toBe(204);
    expect(await WeeklyPlanModel.exists({ _id: p._id })).toBeNull();
  });

  it("invalid id => 400, unknown id => 404", async () => {
    expect((await call(plan.DELETE, { method: "DELETE", id: "zz" })).status).toBe(400);
    expect((await call(plan.DELETE, { method: "DELETE", id: MISSING_ID })).status).toBe(404);
  });
});

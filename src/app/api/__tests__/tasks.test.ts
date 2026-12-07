import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { setClock } from "@/lib/clock";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import * as tasks from "../tasks/route";
import * as task from "../tasks/[id]/route";
import * as taskStatus from "../tasks/[id]/status/route";
import * as goalById from "../goals/[id]/route";
import * as plans from "../weekly-plans/route";
import { MISSING_ID, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(async () => {
  setClock(null);
  await clearTestMongo();
});
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

async function seedWeek() {
  const goal = await seedGoal();
  const plan = await seedPlan(goal._id, "2026-01-05", "2026-01-11", "w1");
  return { goal, plan };
}

describe("POST /api/tasks", () => {
  it("creates a task => 201 with default status todo", async () => {
    const { plan } = await seedWeek();
    const body = { weeklyPlanId: plan._id.toString(), title: "달리기", dueDate: "2026-01-11" };
    const res = await call(tasks.POST, { method: "POST", body });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ...body, status: "todo" });
  });

  it("unknown weeklyPlanId => 404, nothing created", async () => {
    const body = { weeklyPlanId: MISSING_ID, title: "x", dueDate: "2026-01-06" };
    const res = await call(tasks.POST, { method: "POST", body });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    expect(await TaskModel.countDocuments()).toBe(0);
  });

  it.each(["2026-01-04", "2026-01-12"])("dueDate %s outside plan => 400 DUE_DATE_OUT_OF_RANGE", async (dueDate) => {
    const { plan } = await seedWeek();
    const res = await call(tasks.POST, {
      method: "POST",
      body: { weeklyPlanId: plan._id.toString(), title: "x", dueDate },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("DUE_DATE_OUT_OF_RANGE");
    expect(await TaskModel.countDocuments()).toBe(0);
  });

  it.each([
    ["invalid dueDate", { dueDate: "2026-02-30" }],
    ["bad weeklyPlanId", { weeklyPlanId: "nope" }],
    ["status in body", { status: "carried_over" }],
  ])("%s => 400 VALIDATION_ERROR", async (_name, patch) => {
    const { plan } = await seedWeek();
    const body = { weeklyPlanId: plan._id.toString(), title: "x", dueDate: "2026-01-06", ...patch };
    const res = await call(tasks.POST, { method: "POST", body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(await TaskModel.countDocuments()).toBe(0);
  });
});

describe("PATCH /api/tasks/:id", () => {
  it("updates title and in-range dueDate", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(task.PATCH, {
      method: "PATCH",
      id: t._id.toString(),
      body: { title: "새 제목", dueDate: "2026-01-09" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ title: "새 제목", dueDate: "2026-01-09" });
  });

  it("dueDate outside plan but inside a sibling plan => 409 with suggestedWeeklyPlanId, not saved", async () => {
    const { goal, plan } = await seedWeek();
    const next = await seedPlan(goal._id, "2026-01-12", "2026-01-18", "w2");
    const otherGoal = await seedGoal();
    await seedPlan(otherGoal._id, "2026-01-12", "2026-01-18", "foreign");
    const t = await seedTask(plan._id, "2026-01-06");

    const res = await call(task.PATCH, { method: "PATCH", id: t._id.toString(), body: { dueDate: "2026-01-14" } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("SUGGEST_WEEKLY_PLAN");
    expect(res.body.error.details.suggestedWeeklyPlanId).toBe(next._id.toString());
    expect(await TaskModel.findById(t._id).lean()).toMatchObject({ dueDate: "2026-01-06", weeklyPlanId: plan._id });
  });

  it("dueDate covered by no plan of the goal => 422 NO_PLAN_FOR_DATE, not saved", async () => {
    const { plan } = await seedWeek();
    const otherGoal = await seedGoal();
    await seedPlan(otherGoal._id, "2026-02-01", "2026-02-07"); // other goal's plan must not be suggested
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(task.PATCH, {
      method: "PATCH",
      id: t._id.toString(),
      body: { dueDate: "2026-02-03", title: "변경" },
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_PLAN_FOR_DATE");
    expect(await TaskModel.findById(t._id).lean()).toMatchObject({ dueDate: "2026-01-06", title: "할 일" });
  });

  it("weeklyPlanId + dueDate that fit the new plan => saved", async () => {
    const { goal, plan } = await seedWeek();
    const next = await seedPlan(goal._id, "2026-01-12", "2026-01-18", "w2");
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(task.PATCH, {
      method: "PATCH",
      id: t._id.toString(),
      body: { weeklyPlanId: next._id.toString(), dueDate: "2026-01-14" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ weeklyPlanId: next._id.toString(), dueDate: "2026-01-14" });
    expect((await TaskModel.findById(t._id).lean())?.weeklyPlanId.toString()).toBe(next._id.toString());
  });

  it("moving to a plan whose range excludes the current dueDate is rejected the same way", async () => {
    const { goal, plan } = await seedWeek();
    const next = await seedPlan(goal._id, "2026-01-12", "2026-01-18", "w2");
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(task.PATCH, {
      method: "PATCH",
      id: t._id.toString(),
      body: { weeklyPlanId: next._id.toString() },
    });
    expect(res.status).toBe(409);
    expect(res.body.error.details.suggestedWeeklyPlanId).toBe(plan._id.toString());
    expect((await TaskModel.findById(t._id).lean())?.weeklyPlanId.toString()).toBe(plan._id.toString());
  });

  it("unknown weeklyPlanId => 404, not saved", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(task.PATCH, { method: "PATCH", id: t._id.toString(), body: { weeklyPlanId: MISSING_ID } });
    expect(res.status).toBe(404);
  });

  it("status cannot be changed here (400), including carried_over", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    for (const status of ["done", "carried_over"]) {
      const res = await call(task.PATCH, { method: "PATCH", id: t._id.toString(), body: { status } });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect((await TaskModel.findById(t._id).lean())?.status).toBe("todo");
  });

  it("invalid id => 400, unknown id => 404", async () => {
    expect((await call(task.PATCH, { method: "PATCH", id: "x", body: { title: "a" } })).status).toBe(400);
    expect((await call(task.PATCH, { method: "PATCH", id: MISSING_ID, body: { title: "a" } })).status).toBe(404);
    expect((await call(task.GET, { id: MISSING_ID })).status).toBe(404);
  });
});

describe("PATCH /api/tasks/:id/status", () => {
  it("changes status and returns plan and goal progress", async () => {
    const { goal, plan } = await seedWeek();
    const other = await seedPlan(goal._id, "2026-01-12", "2026-01-18");
    const t = await seedTask(plan._id, "2026-01-06");
    await seedTask(plan._id, "2026-01-07");
    await seedTask(other._id, "2026-01-13", "done");
    // Keep both plans open: an ended plan reports its frozen snapshot instead of live progress.
    setClock(() => new Date(2026, 0, 6, 12));

    const res = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "done" } });
    expect(res.status).toBe(200);
    expect(res.body.task).toMatchObject({ id: t._id.toString(), status: "done" });
    expect(res.body.weeklyPlanProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect(res.body.goalProgress).toEqual({ done: 2, total: 3, percent: 67, empty: false });

    const back = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "doing" } });
    expect(back.body.task.status).toBe("doing");
    expect(back.body.weeklyPlanProgress.done).toBe(0);
  });

  it("in an ended week returns the snapshot-based plan and goal progress (live value stays out)", async () => {
    const { goal, plan } = await seedWeek();
    const open = await seedPlan(goal._id, "2026-01-12", "2026-01-18");
    const t = await seedTask(plan._id, "2026-01-06");
    await seedTask(plan._id, "2026-01-07");
    await seedTask(open._id, "2026-01-13", "done");
    await WeeklyPlanModel.updateOne(
      { _id: plan._id },
      { $set: { snapshot: { done: 0, total: 2, percent: 0, capturedAt: new Date(2026, 0, 12) } } },
    );
    setClock(() => new Date(2026, 0, 14, 9));

    const res = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "done" } });
    expect(res.status).toBe(200);
    expect(res.body.task.status).toBe("done");
    // live would be 1/2 (plan) and 2/3 (goal); the ended plan stays frozen at its snapshot 0/2
    expect(res.body.weeklyPlanProgress).toEqual({ done: 0, total: 2, percent: 0, empty: false });
    expect(res.body.goalProgress).toEqual({ done: 1, total: 3, percent: 33, empty: false });

    // the response matches what the follow-up refetch returns, so the cache does not flicker
    const plansRes = await call(plans.GET, { path: `/api/weekly-plans?goalId=${goal._id}` });
    expect(plansRes.body[0].progress).toEqual(res.body.weeklyPlanProgress);
    const goalRes = await call(goalById.GET, { id: goal._id.toString() });
    expect(goalRes.body.progress).toEqual(res.body.goalProgress);
  });

  it("in an ended week without snapshot freezes it on this first read, then stays unchanged", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    await seedTask(plan._id, "2026-01-07");
    setClock(() => new Date(2026, 0, 14, 9));

    const first = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "done" } });
    expect(first.body.weeklyPlanProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect((await WeeklyPlanModel.findById(plan._id).lean())?.snapshot).toMatchObject({ done: 1, total: 2 });

    const second = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "todo" } });
    expect(second.body.task.status).toBe("todo");
    expect(second.body.weeklyPlanProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect(second.body.goalProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
  });

  it("in an open week keeps returning live progress and writes no snapshot", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    await seedTask(plan._id, "2026-01-07", "done");
    setClock(() => new Date(2026, 0, 11, 23));

    const done = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "done" } });
    expect(done.body.weeklyPlanProgress).toEqual({ done: 2, total: 2, percent: 100, empty: false });
    expect(done.body.goalProgress).toEqual({ done: 2, total: 2, percent: 100, empty: false });

    const back = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "doing" } });
    expect(back.body.weeklyPlanProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect(back.body.goalProgress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    expect((await WeeklyPlanModel.findById(plan._id).lean())?.snapshot).toBeUndefined();
  });

  it.each([{ status: "carried_over" }, { status: "archived" }, {}])("rejects %o => 400", async (body) => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06");
    const res = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect((await TaskModel.findById(t._id).lean())?.status).toBe("todo");
  });

  it("a carried_over task cannot be moved => 409 TASK_CARRIED_OVER", async () => {
    const { plan } = await seedWeek();
    const t = await seedTask(plan._id, "2026-01-06", "carried_over");
    const res = await call(taskStatus.PATCH, { method: "PATCH", id: t._id.toString(), body: { status: "done" } });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("TASK_CARRIED_OVER");
    expect((await TaskModel.findById(t._id).lean())?.status).toBe("carried_over");
  });

  it("invalid id => 400, unknown id => 404", async () => {
    expect((await call(taskStatus.PATCH, { method: "PATCH", id: "x", body: { status: "done" } })).status).toBe(400);
    const res = await call(taskStatus.PATCH, { method: "PATCH", id: MISSING_ID, body: { status: "done" } });
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/tasks/:id", () => {
  it("deletes and progress is recomputed on next read (2/4 -> delete a todo -> 2/3 = 67)", async () => {
    const { goal, plan } = await seedWeek();
    await seedTask(plan._id, "2026-01-06", "done");
    await seedTask(plan._id, "2026-01-07", "done");
    const todo = await seedTask(plan._id, "2026-01-08", "todo");
    await seedTask(plan._id, "2026-01-09", "doing");
    // Keep the plan open: an ended plan's progress is frozen by its snapshot (US-005).
    setClock(() => new Date(2026, 0, 9));

    const before = await call(plans.GET, { path: `/api/weekly-plans?goalId=${goal._id}` });
    expect(before.body[0].progress).toEqual({ done: 2, total: 4, percent: 50, empty: false });

    const res = await call(task.DELETE, { method: "DELETE", id: todo._id.toString() });
    expect(res.status).toBe(204);
    expect(await TaskModel.exists({ _id: todo._id })).toBeNull();

    const after = await call(plans.GET, { path: `/api/weekly-plans?goalId=${goal._id}` });
    expect(after.body[0].progress).toEqual({ done: 2, total: 3, percent: 67, empty: false });
  });

  it("invalid id => 400, unknown id => 404", async () => {
    expect((await call(task.DELETE, { method: "DELETE", id: "x" })).status).toBe(400);
    expect((await call(task.DELETE, { method: "DELETE", id: MISSING_ID })).status).toBe(404);
  });
});

describe("GET /api/tasks", () => {
  async function seedViews() {
    const g26 = await seedGoal(2026);
    const g25 = await seedGoal(2025);
    const w1 = await seedPlan(g26._id, "2026-01-05", "2026-01-11", "w1");
    const w2 = await seedPlan(g26._id, "2026-01-12", "2026-01-18", "w2");
    const old = await seedPlan(g25._id, "2025-12-29", "2026-01-04", "old");
    const a = await seedTask(w1._id, "2026-01-06", "todo", "a");
    const b = await seedTask(w1._id, "2026-01-06", "done", "b");
    const c = await seedTask(w2._id, "2026-01-13", "doing", "c");
    const d = await seedTask(old._id, "2026-01-02", "done", "d");
    return { w1, w2, a, b, c, d };
  }

  const titles = (body: { title: string }[]) => body.map((t) => t.title).sort();

  it("view=daily&date= returns only tasks due that day", async () => {
    await seedViews();
    const res = await call(tasks.GET, { path: "/api/tasks?view=daily&date=2026-01-06" });
    expect(res.status).toBe(200);
    expect(titles(res.body)).toEqual(["a", "b"]);
  });

  it("view=weekly&weeklyPlanId= returns only that plan's tasks", async () => {
    const { w2 } = await seedViews();
    const res = await call(tasks.GET, { path: `/api/tasks?view=weekly&weeklyPlanId=${w2._id}` });
    expect(titles(res.body)).toEqual(["c"]);
  });

  it("view=yearly&year= returns tasks whose plan belongs to a goal of that year", async () => {
    await seedViews();
    expect(titles((await call(tasks.GET, { path: "/api/tasks?view=yearly&year=2026" })).body)).toEqual(["a", "b", "c"]);
    expect(titles((await call(tasks.GET, { path: "/api/tasks?view=yearly&year=2025" })).body)).toEqual(["d"]);
    expect((await call(tasks.GET, { path: "/api/tasks?view=yearly&year=2030" })).body).toEqual([]);
  });

  it("status= filters alone and combined with a view", async () => {
    await seedViews();
    expect(titles((await call(tasks.GET, { path: "/api/tasks?status=done" })).body)).toEqual(["b", "d"]);
    const combined = await call(tasks.GET, { path: "/api/tasks?view=yearly&year=2026&status=done" });
    expect(titles(combined.body)).toEqual(["b"]);
    const daily = await call(tasks.GET, { path: "/api/tasks?view=daily&date=2026-01-06&status=todo" });
    expect(titles(daily.body)).toEqual(["a"]);
  });

  it("returns task fields in the API shape", async () => {
    const { a, w1 } = await seedViews();
    const res = await call(tasks.GET, { path: `/api/tasks?view=weekly&weeklyPlanId=${w1._id}&status=todo` });
    expect(res.body).toEqual([
      expect.objectContaining({ id: a._id.toString(), weeklyPlanId: w1._id.toString(), dueDate: "2026-01-06" }),
    ]);
  });

  it.each([
    "view=daily",
    "view=daily&date=2026-02-30",
    "view=weekly",
    "view=weekly&weeklyPlanId=bad",
    "view=yearly",
    "view=yearly&year=20x6",
    "view=monthly",
    "status=archived",
  ])("rejects %s => 400 VALIDATION_ERROR", async (qs) => {
    const res = await call(tasks.GET, { path: `/api/tasks?${qs}` });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(typeof res.body.error.message).toBe("string");
  });
});

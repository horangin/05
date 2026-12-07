import { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { setClock } from "@/lib/clock";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import * as dashboard from "../dashboard/route";
import * as goal from "../goals/[id]/route";
import * as goals from "../goals/route";
import * as carryOver from "../tasks/carry-over/route";
import * as task from "../tasks/[id]/route";
import * as taskStatus from "../tasks/[id]/status/route";
import * as tasks from "../tasks/route";
import * as plan from "../weekly-plans/[id]/route";
import * as plans from "../weekly-plans/route";
import { MISSING_ID, USER_A, USER_B, call, seedGoal, seedPlan, seedTask, type TestUser } from "./helpers";

beforeAll(startTestMongo);
afterEach(async () => {
  setClock(null);
  await clearTestMongo();
});
afterAll(stopTestMongo);

/** Every Goal / WeeklyPlan / Task document of one owner, read without scope (used to prove nothing changed). */
async function dumpOf(user: TestUser) {
  return withoutUserScope(async () => ({
    goals: await GoalModel.find({ userId: user.id }).sort({ _id: 1 }).lean(),
    plans: await WeeklyPlanModel.find({ userId: user.id }).sort({ _id: 1 }).lean(),
    tasks: await TaskModel.find({ userId: user.id }).sort({ _id: 1 }).lean(),
  }));
}

/**
 * A: one 2026 goal with two weeks (1 done of 3 tasks, plus 1 carried_over), B: one 2026 goal with two weeks and one
 * todo task. Ids are returned as strings for the API calls.
 */
async function seedWorld() {
  const gA = await seedGoal(2026, "A 목표", USER_A);
  const pA1 = await seedPlan(gA._id, "2026-01-05", "2026-01-11", "A 1주차", USER_A);
  const pA2 = await seedPlan(gA._id, "2026-01-12", "2026-01-18", "A 2주차", USER_A);
  const tA1 = await seedTask(pA1._id, "2026-01-06", "todo", "A 할 일 1", USER_A);
  const tA2 = await seedTask(pA1._id, "2026-01-07", "done", "A 할 일 2", USER_A);
  const tA3 = await seedTask(pA2._id, "2026-01-13", "doing", "A 할 일 3", USER_A);
  const tA4 = await seedTask(pA2._id, "2026-01-14", "carried_over", "A 이월 원본", USER_A);

  const gB = await seedGoal(2026, "B 목표", USER_B);
  const pB1 = await seedPlan(gB._id, "2026-01-05", "2026-01-11", "B 1주차", USER_B);
  const pB2 = await seedPlan(gB._id, "2026-01-12", "2026-01-18", "B 2주차", USER_B);
  const tB1 = await seedTask(pB1._id, "2026-01-06", "todo", "B 할 일", USER_B);

  const id = (doc: { _id: Types.ObjectId }) => doc._id.toString();
  return {
    gA: id(gA),
    pA1: id(pA1),
    pA2: id(pA2),
    tA1: id(tA1),
    tA2: id(tA2),
    tA3: id(tA3),
    tA4: id(tA4),
    gB: id(gB),
    pB1: id(pB1),
    pB2: id(pB2),
    tB1: id(tB1),
  };
}

const asB = { as: USER_B };

describe("lists only contain the caller's documents", () => {
  it("goals, weekly plans and tasks of A never appear for B (with or without filters pointing at A)", async () => {
    const w = await seedWorld();

    const goalList = await call(goals.GET, { path: "/api/goals?year=2026", ...asB });
    expect(goalList.status).toBe(200);
    expect(goalList.body.map((g: { id: string }) => g.id)).toEqual([w.gB]);

    // userId in the query string is not a filter: it is stripped and the session user still applies.
    const spoofed = await call(goals.GET, { path: `/api/goals?userId=${USER_A.id}`, ...asB });
    expect(spoofed.body.map((g: { id: string }) => g.id)).toEqual([w.gB]);

    const planList = await call(plans.GET, { path: "/api/weekly-plans", ...asB });
    expect(planList.body.map((p: { id: string }) => p.id)).toEqual([w.pB1, w.pB2]);
    expect((await call(plans.GET, { path: `/api/weekly-plans?goalId=${w.gA}`, ...asB })).body).toEqual([]);

    const taskList = await call(tasks.GET, { path: "/api/tasks", ...asB });
    expect(taskList.body.map((t: { id: string }) => t.id)).toEqual([w.tB1]);
    expect((await call(tasks.GET, { path: `/api/tasks?view=weekly&weeklyPlanId=${w.pA1}`, ...asB })).body).toEqual([]);
    expect(
      (await call(tasks.GET, { path: "/api/tasks?view=daily&date=2026-01-06", ...asB })).body.map(
        (t: { id: string }) => t.id,
      ),
    ).toEqual([w.tB1]);
    expect(
      (await call(tasks.GET, { path: "/api/tasks?view=yearly&year=2026", ...asB })).body.map((t: { id: string }) => t.id),
    ).toEqual([w.tB1]);

    // A still sees exactly its own documents.
    expect((await call(goals.GET, { path: "/api/goals" })).body.map((g: { id: string }) => g.id)).toEqual([w.gA]);
    expect((await call(tasks.GET, { path: "/api/tasks" })).body).toHaveLength(4);
  });
});

describe("direct access to another user's id is indistinguishable from a missing id (404)", () => {
  const cases = [
    ["goal", goal, "gA", { title: "hacked" }],
    ["weekly plan", plan, "pA1", { title: "hacked" }],
    ["task", task, "tA1", { title: "hacked" }],
  ] as const;

  it.each(cases)("%s: GET / PATCH / DELETE (all modes) => same 404 as a missing id, A unchanged", async (_n, route, key, patch) => {
    const w = await seedWorld();
    const before = await dumpOf(USER_A);
    const foreignId = w[key];

    const missing = await call(route.GET, { id: MISSING_ID, ...asB });
    const foreign = await call(route.GET, { id: foreignId, ...asB });
    expect(missing.status).toBe(404);
    expect(foreign).toEqual(missing);

    const patchMissing = await call(route.PATCH, { method: "PATCH", id: MISSING_ID, body: patch, ...asB });
    const patchForeign = await call(route.PATCH, { method: "PATCH", id: foreignId, body: patch, ...asB });
    expect(patchMissing.status).toBe(404);
    expect(patchForeign).toEqual(patchMissing);

    for (const query of ["", "?mode=cascade", `?mode=detach&targetId=${w.gB}`, `?mode=detach&targetId=${w.pB1}`]) {
      const path = `/api/x${route === task ? "" : query}`;
      const delMissing = await call(route.DELETE, { method: "DELETE", id: MISSING_ID, path, ...asB });
      const delForeign = await call(route.DELETE, { method: "DELETE", id: foreignId, path, ...asB });
      expect(delMissing.status).toBe(404);
      expect(delForeign).toEqual(delMissing);
    }
    expect(await dumpOf(USER_A)).toEqual(before);
  });

  it("task status: B changing A's task => 404, A unchanged", async () => {
    const w = await seedWorld();
    const before = await dumpOf(USER_A);
    const missing = await call(taskStatus.PATCH, { method: "PATCH", id: MISSING_ID, body: { status: "done" }, ...asB });
    const foreign = await call(taskStatus.PATCH, { method: "PATCH", id: w.tA1, body: { status: "done" }, ...asB });
    expect(missing.status).toBe(404);
    expect(foreign).toEqual(missing);
    expect(await dumpOf(USER_A)).toEqual(before);
  });
});

describe("another user's document as parent / target => 404, nothing written", () => {
  it("B creates a weekly plan under A's goal / a task under A's weekly plan", async () => {
    const w = await seedWorld();
    const beforeA = await dumpOf(USER_A);
    const beforeB = await dumpOf(USER_B);

    const planRes = await call(plans.POST, {
      method: "POST",
      body: { goalId: w.gA, title: "침입", startDate: "2026-01-19", endDate: "2026-01-25" },
      ...asB,
    });
    expect(planRes.status).toBe(404);
    expect(planRes.body.error.code).toBe("NOT_FOUND");

    const taskRes = await call(tasks.POST, {
      method: "POST",
      body: { weeklyPlanId: w.pA1, title: "침입", dueDate: "2026-01-06" },
      ...asB,
    });
    expect(taskRes.status).toBe(404);
    expect(taskRes.body.error.code).toBe("NOT_FOUND");

    expect(await dumpOf(USER_A)).toEqual(beforeA);
    expect(await dumpOf(USER_B)).toEqual(beforeB);
  });

  it("B re-parents its own plan to A's goal / its own task to A's plan", async () => {
    const w = await seedWorld();
    const beforeA = await dumpOf(USER_A);
    const beforeB = await dumpOf(USER_B);

    const planRes = await call(plan.PATCH, { method: "PATCH", id: w.pB1, body: { goalId: w.gA }, ...asB });
    expect(planRes.status).toBe(404);
    const taskRes = await call(task.PATCH, { method: "PATCH", id: w.tB1, body: { weeklyPlanId: w.pA1 }, ...asB });
    expect(taskRes.status).toBe(404);

    expect(await dumpOf(USER_A)).toEqual(beforeA);
    expect(await dumpOf(USER_B)).toEqual(beforeB);
  });

  it("B's task date change never suggests A's weekly plan (422 instead of 409 SUGGEST_WEEKLY_PLAN)", async () => {
    const w = await seedWorld();
    // A has a plan of B's goal covering 2026-01-20 (forged cross-reference): it must stay invisible to B.
    await seedPlan(new Types.ObjectId(w.gB), "2026-01-19", "2026-01-25", "A 위조", USER_A);
    const res = await call(task.PATCH, { method: "PATCH", id: w.tB1, body: { dueDate: "2026-01-20" }, ...asB });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_PLAN_FOR_DATE");
  });

  it("delete options: B detaching into A's goal / A's weekly plan => 404, nothing changed", async () => {
    const w = await seedWorld();
    const beforeA = await dumpOf(USER_A);
    const beforeB = await dumpOf(USER_B);

    const goalRes = await call(goal.DELETE, {
      method: "DELETE",
      id: w.gB,
      path: `/api/goals/${w.gB}?mode=detach&targetId=${w.gA}`,
      ...asB,
    });
    expect(goalRes.status).toBe(404);
    const planRes = await call(plan.DELETE, {
      method: "DELETE",
      id: w.pB1,
      path: `/api/weekly-plans/${w.pB1}?mode=detach&targetId=${w.pA1}`,
      ...asB,
    });
    expect(planRes.status).toBe(404);

    expect(await dumpOf(USER_A)).toEqual(beforeA);
    expect(await dumpOf(USER_B)).toEqual(beforeB);
  });

  it("delete options: B's cascade only removes B's documents, even when A's documents reference B's", async () => {
    const w = await seedWorld();
    // Forged cross-references (impossible through the API): A's plan under B's goal, A's task in B's plan.
    const forgedPlan = await seedPlan(new Types.ObjectId(w.gB), "2026-02-02", "2026-02-08", "A 위조", USER_A);
    await seedTask(new Types.ObjectId(w.pB1), "2026-01-08", "todo", "A 위조 할 일", USER_A);
    await seedTask(forgedPlan._id, "2026-02-03", "todo", "A 위조 할 일 2", USER_A);
    const beforeA = await dumpOf(USER_A);

    expect((await call(plan.DELETE, { method: "DELETE", id: w.pB1, path: "/api/x?mode=cascade", ...asB })).status).toBe(204);
    expect((await call(goal.DELETE, { method: "DELETE", id: w.gB, path: "/api/x?mode=cascade", ...asB })).status).toBe(204);

    expect(await dumpOf(USER_B)).toEqual({ goals: [], plans: [], tasks: [] });
    expect(await dumpOf(USER_A)).toEqual(beforeA);
  });

  it("delete options: B's detach only moves B's children", async () => {
    const w = await seedWorld();
    await seedTask(new Types.ObjectId(w.pB1), "2026-01-08", "todo", "A 위조 할 일", USER_A);
    const gB2 = await seedGoal(2026, "B 목표 2", USER_B);
    const beforeA = await dumpOf(USER_A);

    const res = await call(goal.DELETE, {
      method: "DELETE",
      id: w.gB,
      path: `/api/x?mode=detach&targetId=${gB2._id}`,
      ...asB,
    });
    expect(res.status).toBe(204);
    const bPlans = (await dumpOf(USER_B)).plans;
    expect(bPlans.map((p) => p.goalId.toString())).toEqual([gB2._id.toString(), gB2._id.toString()]);

    const moveRes = await call(plan.DELETE, {
      method: "DELETE",
      id: w.pB1,
      path: `/api/x?mode=detach&targetId=${w.pB2}`,
      ...asB,
    });
    // B's own task (2026-01-06) does not fit B's week 2: the rule is unchanged and A's forged task is not counted.
    expect(moveRes.status).toBe(422);
    expect(moveRes.body.error.details.taskIds).toEqual([w.tB1]);
    expect(await dumpOf(USER_A)).toEqual(beforeA);
  });
});

describe("carry-over only ever touches the caller's tasks", () => {
  it("B naming A's taskIds or A's weekly plan changes nothing of A", async () => {
    const w = await seedWorld();
    const beforeA = await dumpOf(USER_A);

    const byPlan = await call(carryOver.POST, {
      method: "POST",
      body: { target: "next-week", weeklyPlanId: w.pA1 },
      ...asB,
    });
    expect(byPlan.status).toBe(404);

    const byIds = await call(carryOver.POST, {
      method: "POST",
      body: { target: "next-week", date: "2026-01-06", taskIds: [w.tA1, w.tA3] },
      ...asB,
    });
    expect(byIds.status).toBe(200);
    expect(byIds.body).toEqual({ originals: [], copies: [], moved: [] });

    const byDate = await call(carryOver.POST, {
      method: "POST",
      body: { target: "next-week", date: "2026-01-06" },
      ...asB,
    });
    expect(byDate.status).toBe(200);
    expect(byDate.body.originals.map((t: { id: string }) => t.id)).toEqual([w.tB1]);
    expect(byDate.body.copies).toHaveLength(1);
    expect(byDate.body.copies[0].weeklyPlanId).toBe(w.pB2);

    expect(await dumpOf(USER_A)).toEqual(beforeA);
    const bTasks = (await dumpOf(USER_B)).tasks;
    expect(bTasks.every((t) => t.userId.equals(USER_B.id))).toBe(true);
    expect(bTasks).toHaveLength(2);
  });

  it("the target plan is never another user's plan (422 instead of copying into A's plan)", async () => {
    const w = await seedWorld();
    // A owns a plan of B's goal covering next week of B's week 2 (forged cross-reference).
    await seedPlan(new Types.ObjectId(w.gB), "2026-01-19", "2026-01-25", "A 위조", USER_A);
    await seedTask(new Types.ObjectId(w.pB2), "2026-01-13", "todo", "B 2주차 할 일", USER_B);
    const beforeA = await dumpOf(USER_A);
    const beforeB = await dumpOf(USER_B);

    const res = await call(carryOver.POST, {
      method: "POST",
      body: { target: "next-week", weeklyPlanId: w.pB2 },
      ...asB,
    });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_PLAN_FOR_TARGET");
    expect(await dumpOf(USER_A)).toEqual(beforeA);
    expect(await dumpOf(USER_B)).toEqual(beforeB);
  });
});

describe("progress and dashboard numbers only count the caller's tasks", () => {
  it("/api/goals progress, weekly plan progress, status response and dashboard ignore A's tasks", async () => {
    setClock(() => new Date(2026, 0, 8, 12));
    const w = await seedWorld();
    // A's forged tasks inside B's plans must not count for B.
    await seedTask(new Types.ObjectId(w.pB1), "2026-01-07", "done", "A 위조 done", USER_A);
    await seedTask(new Types.ObjectId(w.pB1), "2026-01-08", "carried_over", "A 위조 이월", USER_A);

    const goalList = await call(goals.GET, { path: "/api/goals?year=2026", ...asB });
    expect(goalList.body).toHaveLength(1);
    expect(goalList.body[0].progress).toMatchObject({ done: 0, total: 1, percent: 0 });

    const planRes = await call(plan.GET, { id: w.pB1, ...asB });
    expect(planRes.body.progress).toMatchObject({ done: 0, total: 1 });

    const status = await call(taskStatus.PATCH, { method: "PATCH", id: w.tB1, body: { status: "done" }, ...asB });
    expect(status.status).toBe(200);
    expect(status.body.weeklyPlanProgress).toMatchObject({ done: 1, total: 1, percent: 100 });
    expect(status.body.goalProgress).toMatchObject({ done: 1, total: 1, percent: 100 });

    const dash = await call(dashboard.GET, { path: "/api/dashboard?year=2026", ...asB });
    expect(dash.status).toBe(200);
    expect(dash.body.goals.map((g: { id: string }) => g.id)).toEqual([w.gB]);
    expect(dash.body.goals[0].progress).toMatchObject({ done: 1, total: 1 });
    expect(dash.body.weeks.map((week: { weeklyPlanId: string }) => week.weeklyPlanId)).toEqual([w.pB1, w.pB2]);
    expect(dash.body.carryOver.total).toBe(0);

    // A's own numbers are unaffected by B (A: 1 done of 4, 1 carried_over).
    const aGoals = await call(goals.GET, { path: "/api/goals?year=2026" });
    expect(aGoals.body[0].progress).toMatchObject({ done: 1, total: 4 });
    const aDash = await call(dashboard.GET, { path: "/api/dashboard?year=2026" });
    expect(aDash.body.goals.map((g: { id: string }) => g.id)).toEqual([w.gA]);
    expect(aDash.body.carryOver.total).toBe(1);
  });

  it("B reading its ended weeks never snapshots A's weeks", async () => {
    setClock(() => new Date(2026, 2, 1, 12));
    await seedWorld();
    await call(plans.GET, { path: "/api/weekly-plans", ...asB });
    await call(dashboard.GET, { path: "/api/dashboard?year=2026", ...asB });
    const aPlans = (await dumpOf(USER_A)).plans;
    expect(aPlans.every((p) => p.snapshot === undefined)).toBe(true);
    const bPlans = (await dumpOf(USER_B)).plans;
    expect(bPlans.map((p) => p.snapshot?.total)).toEqual([1, 0]);
  });
});

describe("ownership is set by the server only", () => {
  it("created documents belong to the session user", async () => {
    const g = await call(goals.POST, { method: "POST", body: { title: "B 새 목표", year: 2026 }, ...asB });
    expect(g.status).toBe(201);
    const p = await call(plans.POST, {
      method: "POST",
      body: { goalId: g.body.id, title: "B 새 주차", startDate: "2026-01-05", endDate: "2026-01-11" },
      ...asB,
    });
    expect(p.status).toBe(201);
    const t = await call(tasks.POST, {
      method: "POST",
      body: { weeklyPlanId: p.body.id, title: "B 새 할 일", dueDate: "2026-01-06" },
      ...asB,
    });
    expect(t.status).toBe(201);
    const stored = await dumpOf(USER_B);
    expect([stored.goals, stored.plans, stored.tasks].map((list) => list.length)).toEqual([1, 1, 1]);
    expect(await dumpOf(USER_A)).toEqual({ goals: [], plans: [], tasks: [] });
  });

  it("a userId in any request body is rejected with 400 VALIDATION_ERROR and nothing changes", async () => {
    const w = await seedWorld();
    const beforeA = await dumpOf(USER_A);
    const beforeB = await dumpOf(USER_B);
    const userId = USER_A.id.toString();
    const attempts = [
      call(goals.POST, { method: "POST", body: { title: "x", year: 2026, userId }, ...asB }),
      call(goal.PATCH, { method: "PATCH", id: w.gB, body: { title: "x", userId }, ...asB }),
      call(plans.POST, {
        method: "POST",
        body: { goalId: w.gB, title: "x", startDate: "2026-01-19", endDate: "2026-01-25", userId },
        ...asB,
      }),
      call(plan.PATCH, { method: "PATCH", id: w.pB1, body: { title: "x", userId }, ...asB }),
      call(tasks.POST, { method: "POST", body: { weeklyPlanId: w.pB1, title: "x", dueDate: "2026-01-06", userId }, ...asB }),
      call(task.PATCH, { method: "PATCH", id: w.tB1, body: { title: "x", userId }, ...asB }),
      call(taskStatus.PATCH, { method: "PATCH", id: w.tB1, body: { status: "done", userId }, ...asB }),
      call(carryOver.POST, { method: "POST", body: { target: "next-week", date: "2026-01-06", userId }, ...asB }),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(await dumpOf(USER_A)).toEqual(beforeA);
    expect(await dumpOf(USER_B)).toEqual(beforeB);
  });
});

describe("legacy documents without userId (before migration) are visible to nobody", () => {
  it("lists skip them and id access is 404 for every user", async () => {
    const legacyGoal = new Types.ObjectId();
    const legacyPlan = new Types.ObjectId();
    const legacyTask = new Types.ObjectId();
    // Written through the raw driver on purpose: schema validation would require userId.
    await GoalModel.collection.insertOne({ _id: legacyGoal, title: "레거시", year: 2026 });
    await WeeklyPlanModel.collection.insertOne({
      _id: legacyPlan,
      goalId: legacyGoal,
      title: "레거시 주",
      startDate: "2026-01-05",
      endDate: "2026-01-11",
    });
    await TaskModel.collection.insertOne({
      _id: legacyTask,
      weeklyPlanId: legacyPlan,
      title: "레거시 할 일",
      dueDate: "2026-01-06",
      status: "todo",
      order: 0,
    });
    const rawBefore = await withoutUserScope(async () => [
      await GoalModel.find().lean(),
      await WeeklyPlanModel.find().lean(),
      await TaskModel.find().lean(),
    ]);

    for (const user of [USER_A, USER_B]) {
      const as = { as: user };
      expect((await call(goals.GET, { path: "/api/goals", ...as })).body).toEqual([]);
      expect((await call(plans.GET, { path: "/api/weekly-plans", ...as })).body).toEqual([]);
      expect((await call(tasks.GET, { path: "/api/tasks", ...as })).body).toEqual([]);
      expect((await call(goal.GET, { id: legacyGoal.toString(), ...as })).status).toBe(404);
      expect((await call(plan.GET, { id: legacyPlan.toString(), ...as })).status).toBe(404);
      expect((await call(task.GET, { id: legacyTask.toString(), ...as })).status).toBe(404);
      expect((await call(task.PATCH, { method: "PATCH", id: legacyTask.toString(), body: { title: "x" }, ...as })).status).toBe(404);
      expect((await call(task.DELETE, { method: "DELETE", id: legacyTask.toString(), ...as })).status).toBe(404);
      expect(
        (await call(goal.DELETE, { method: "DELETE", id: legacyGoal.toString(), path: "/api/x?mode=cascade", ...as })).status,
      ).toBe(404);
      const dash = await call(dashboard.GET, { path: "/api/dashboard?year=2026", ...as });
      expect(dash.body.goals).toEqual([]);
    }

    expect(
      await withoutUserScope(async () => [
        await GoalModel.find().lean(),
        await WeeklyPlanModel.find().lean(),
        await TaskModel.find().lean(),
      ]),
    ).toEqual(rawBefore);
  });
});

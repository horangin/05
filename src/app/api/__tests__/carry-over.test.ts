import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { setClock } from "@/lib/clock";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import * as carryOver from "../tasks/carry-over/route";
import * as taskStatus from "../tasks/[id]/status/route";
import * as plans from "../weekly-plans/route";
import * as plan from "../weekly-plans/[id]/route";
import { MISSING_ID, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(async () => {
  setClock(null);
  await clearTestMongo();
});
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

async function seedTwoWeeks() {
  const goal = await seedGoal();
  const w1 = await seedPlan(goal._id, "2026-01-05", "2026-01-11", "w1");
  const w2 = await seedPlan(goal._id, "2026-01-12", "2026-01-18", "w2");
  return { goal, w1, w2 };
}

function post(body: unknown) {
  return call(carryOver.POST, { method: "POST", path: "/api/tasks/carry-over", body });
}

async function allTasks() {
  return TaskModel.find().sort({ _id: 1 }).lean();
}

describe("POST /api/tasks/carry-over", () => {
  it("next-week: carries only todo/doing, leaves done untouched, links copy to original", async () => {
    const { w1, w2 } = await seedTwoWeeks();
    const todo = await seedTask(w1._id, "2026-01-06", "todo", "스쿼트");
    const doing = await seedTask(w1._id, "2026-01-07", "doing", "러닝");
    const done = await seedTask(w1._id, "2026-01-08", "done", "요가");
    const doneBefore = await TaskModel.findById(done._id).lean();

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-week" });

    expect(res.status).toBe(200);
    expect(res.body.originals).toHaveLength(2);
    expect(res.body.copies).toHaveLength(2);
    expect(res.body.moved).toEqual([]);

    // originals stay in w1 as carried_over
    for (const original of [todo, doing]) {
      const reloaded = await TaskModel.findById(original._id).lean();
      expect(reloaded).toMatchObject({ status: "carried_over", weeklyPlanId: w1._id });
    }
    // done is byte-for-byte unchanged
    expect(await TaskModel.findById(done._id).lean()).toEqual(doneBefore);

    // copies are todo in w2, +7 days, linked through carriedOverFromId
    const copies = await TaskModel.find({ carriedOverFromId: { $exists: true } }).sort({ dueDate: 1 }).lean();
    expect(copies.map((c) => [c.title, c.dueDate, c.status, c.weeklyPlanId.toString(), c.carriedOverFromId?.toString()])).toEqual([
      ["스쿼트", "2026-01-13", "todo", w2._id.toString(), todo._id.toString()],
      ["러닝", "2026-01-14", "todo", w2._id.toString(), doing._id.toString()],
    ]);
    expect(res.body.copies[0]).toMatchObject({ status: "todo", carriedOverFromId: todo._id.toString() });
  });

  it("next-day with date: copy lands in the plan containing dueDate + 1", async () => {
    // 01-11 is w1's last day, so 01-12 belongs to w2: crossing plans still carries over + copies
    const { w1, w2 } = await seedTwoWeeks();
    const sunday = await seedTask(w1._id, "2026-01-11", "todo", "일요일 할 일");
    const res = await post({ date: "2026-01-11", target: "next-day" });

    expect(res.status).toBe(200);
    expect(res.body.originals[0]).toMatchObject({ id: sunday._id.toString(), status: "carried_over", weeklyPlanId: w1._id.toString() });
    expect(res.body.copies[0]).toMatchObject({
      weeklyPlanId: w2._id.toString(),
      dueDate: "2026-01-12",
      status: "todo",
      carriedOverFromId: sunday._id.toString(),
    });
    expect(res.body.moved).toEqual([]);
  });

  it("taskIds limits the carry-over and done ids in taskIds are ignored", async () => {
    const { w1 } = await seedTwoWeeks();
    const a = await seedTask(w1._id, "2026-01-06", "todo", "a");
    const b = await seedTask(w1._id, "2026-01-06", "todo", "b");
    const d = await seedTask(w1._id, "2026-01-06", "done", "d");

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-day", taskIds: [a._id.toString(), d._id.toString()] });

    expect(res.status).toBe(200);
    // only a is processed (moved within w1, see below); b and the done d are untouched
    expect(res.body.originals).toEqual([]);
    expect(res.body.moved.map((t: { id: string }) => t.id)).toEqual([a._id.toString()]);
    expect((await TaskModel.findById(b._id).lean())?.status).toBe("todo");
    expect((await TaskModel.findById(d._id).lean())?.status).toBe("done");
    // next day (01-07) is still inside w1, so a is moved within w1 instead of being copied
    expect(res.body.copies).toEqual([]);
    expect(res.body.moved).toEqual([
      expect.objectContaining({ id: a._id.toString(), weeklyPlanId: w1._id.toString(), dueDate: "2026-01-07", status: "todo" }),
    ]);
    expect(await TaskModel.findById(b._id).lean()).toMatchObject({ dueDate: "2026-01-06" });
  });

  it("next-day inside the same plan: only dueDate moves (no copy, no carried_over) and the plan can reach 100%", async () => {
    const { w1 } = await seedTwoWeeks();
    const doing = await seedTask(w1._id, "2026-01-06", "doing", "러닝");
    setClock(() => new Date(2026, 0, 6, 12));

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-day" });

    expect(res.status).toBe(200);
    expect(res.body.originals).toEqual([]);
    expect(res.body.copies).toEqual([]);
    expect(res.body.moved).toHaveLength(1);
    expect(res.body.moved[0]).toMatchObject({ id: doing._id.toString(), weeklyPlanId: w1._id.toString(), dueDate: "2026-01-07", status: "doing" });
    expect(res.body.moved[0]).not.toHaveProperty("carriedOverFromId");

    const stored = await allTasks();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ _id: doing._id, dueDate: "2026-01-07", status: "doing" });
    expect(stored[0].carriedOverFromId).toBeUndefined();
    expect((await call(plan.GET, { id: w1._id.toString() })).body.progress).toEqual({ done: 0, total: 1, percent: 0, empty: false });

    const completed = await call(taskStatus.PATCH, { method: "PATCH", id: doing._id.toString(), body: { status: "done" } });
    expect(completed.status).toBe(200);
    expect(completed.body.weeklyPlanProgress).toEqual({ done: 1, total: 1, percent: 100, empty: false });
    expect((await call(plan.GET, { id: w1._id.toString() })).body.progress.percent).toBe(100);
  });

  it("mixed request: same-plan tasks are moved, cross-plan tasks are carried over and copied", async () => {
    const { w1, w2 } = await seedTwoWeeks();
    const wed = await seedTask(w1._id, "2026-01-07", "todo", "수요일");
    const sun = await seedTask(w1._id, "2026-01-11", "doing", "일요일");
    const done = await seedTask(w1._id, "2026-01-08", "done", "완료");
    const doneBefore = await TaskModel.findById(done._id).lean();

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-day" });

    expect(res.status).toBe(200);
    expect(res.body.moved.map((t: { id: string; dueDate: string; status: string }) => [t.id, t.dueDate, t.status])).toEqual([
      [wed._id.toString(), "2026-01-08", "todo"],
    ]);
    expect(res.body.originals).toEqual([
      expect.objectContaining({ id: sun._id.toString(), status: "carried_over", weeklyPlanId: w1._id.toString(), dueDate: "2026-01-11" }),
    ]);
    expect(res.body.copies).toEqual([
      expect.objectContaining({ weeklyPlanId: w2._id.toString(), dueDate: "2026-01-12", status: "todo", carriedOverFromId: sun._id.toString() }),
    ]);
    expect(await TaskModel.findById(wed._id).lean()).toMatchObject({ weeklyPlanId: w1._id, dueDate: "2026-01-08", status: "todo" });
    expect(await TaskModel.findById(done._id).lean()).toEqual(doneBefore);
    expect(await TaskModel.countDocuments()).toBe(4);
  });

  it("mixed request with a missing target plan => 422 and the same-plan task is not moved either", async () => {
    const goal = await seedGoal();
    const w1 = await seedPlan(goal._id, "2026-01-05", "2026-01-11", "w1");
    await seedTask(w1._id, "2026-01-07", "todo", "same plan");
    await seedTask(w1._id, "2026-01-11", "doing", "no target");
    const before = await allTasks();

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-day" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_PLAN_FOR_TARGET");
    expect(res.body.error.details.missing).toEqual([expect.objectContaining({ dueDate: "2026-01-12" })]);
    expect(await allTasks()).toEqual(before);
  });

  it("no plan for the target period => 422 and no document changes (no partial apply)", async () => {
    const goal = await seedGoal();
    const w1 = await seedPlan(goal._id, "2026-01-05", "2026-01-11", "w1");
    await seedPlan(goal._id, "2026-01-12", "2026-01-12", "monday only");
    // 01-05 + 7 = 01-12 has a plan; 01-06 + 7 = 01-13 has none
    await seedTask(w1._id, "2026-01-05", "todo", "ok");
    await seedTask(w1._id, "2026-01-06", "doing", "no target");
    await seedTask(w1._id, "2026-01-07", "done", "done");
    const before = await allTasks();
    const plansBefore = await WeeklyPlanModel.find().sort({ _id: 1 }).lean();

    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-week" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("NO_PLAN_FOR_TARGET");
    expect(res.body.error.details.missing).toEqual([expect.objectContaining({ dueDate: "2026-01-13" })]);
    expect(await allTasks()).toEqual(before);
    expect(await WeeklyPlanModel.find().sort({ _id: 1 }).lean()).toEqual(plansBefore);
  });

  it("a plan of another goal is not a valid target => 422", async () => {
    const { w2 } = await seedTwoWeeks();
    await seedTask(w2._id, "2026-01-18", "todo");
    const other = await seedGoal(2026, "다른 목표");
    await seedPlan(other._id, "2026-01-19", "2026-01-25", "foreign");
    const before = await allTasks();

    const res = await post({ weeklyPlanId: w2._id.toString(), target: "next-week" });
    expect(res.status).toBe(422);
    expect(await allTasks()).toEqual(before);
  });

  it("nothing unfinished => 200 with empty result", async () => {
    const { w1 } = await seedTwoWeeks();
    await seedTask(w1._id, "2026-01-06", "done");
    const res = await post({ weeklyPlanId: w1._id.toString(), target: "next-week" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ originals: [], copies: [], moved: [] });
  });

  it.each([
    ["missing scope", { target: "next-day" }],
    ["both scopes", { target: "next-day", weeklyPlanId: MISSING_ID, date: "2026-01-06" }],
    ["bad target", { target: "tomorrow", date: "2026-01-06" }],
    ["invalid date", { target: "next-day", date: "2026-02-30" }],
    ["empty taskIds", { target: "next-day", date: "2026-01-06", taskIds: [] }],
  ])("%s => 400 VALIDATION_ERROR", async (_name, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("unknown weeklyPlanId => 404", async () => {
    const res = await post({ weeklyPlanId: MISSING_ID, target: "next-week" });
    expect(res.status).toBe(404);
  });

  it("4 tasks with done 2 + carried over 2 => original plan stays 2/4 = 50% and never rises", async () => {
    const { w1, w2 } = await seedTwoWeeks();
    await seedTask(w1._id, "2026-01-05", "done");
    await seedTask(w1._id, "2026-01-06", "done");
    const a = await seedTask(w1._id, "2026-01-07", "todo");
    await seedTask(w1._id, "2026-01-08", "doing");
    // keep w1 open so live aggregation (not a snapshot) is what's being asserted
    setClock(() => new Date(2026, 0, 6, 12));

    expect((await post({ weeklyPlanId: w1._id.toString(), target: "next-week" })).status).toBe(200);
    const after = await call(plan.GET, { id: w1._id.toString() });
    expect(after.body.progress).toEqual({ done: 2, total: 4, percent: 50, empty: false });

    // the carried_over original cannot be completed
    const blocked = await call(taskStatus.PATCH, { method: "PATCH", id: a._id.toString(), body: { status: "done" } });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("TASK_CARRIED_OVER");

    // completing the copies counts for w2 only
    const copies = await TaskModel.find({ weeklyPlanId: w2._id }).lean();
    const results = [];
    for (const copy of copies) {
      results.push(await call(taskStatus.PATCH, { method: "PATCH", id: copy._id.toString(), body: { status: "done" } }));
    }
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(results[1].body.weeklyPlanProgress).toEqual({ done: 2, total: 2, percent: 100, empty: false });
    expect((await call(plan.GET, { id: w1._id.toString() })).body.progress.percent).toBe(50);
  });
});

describe("ended weekly plan progress snapshot", () => {
  it("stores snapshot on the first read after endDate < today and keeps it fixed afterwards", async () => {
    const { w1 } = await seedTwoWeeks();
    const t1 = await seedTask(w1._id, "2026-01-05", "done");
    await seedTask(w1._id, "2026-01-06", "todo");

    // still open (today == endDate): live progress, no snapshot stored
    setClock(() => new Date(2026, 0, 11, 23, 0));
    const open = await call(plan.GET, { id: w1._id.toString() });
    expect(open.body.progress.percent).toBe(50);
    expect(open.body.snapshot).toBeUndefined();
    expect((await WeeklyPlanModel.findById(w1._id).lean())?.snapshot).toBeUndefined();

    // ended: first read stores the snapshot
    const captured = new Date(2026, 0, 12, 9, 0);
    setClock(() => captured);
    const first = await call(plan.GET, { id: w1._id.toString() });
    expect(first.body.snapshot).toEqual({ done: 1, total: 2, percent: 50, capturedAt: captured.toISOString() });
    expect(first.body.progress).toEqual({ done: 1, total: 2, percent: 50, empty: false });
    const stored = (await WeeklyPlanModel.findById(w1._id).lean())?.snapshot;
    expect(stored).toMatchObject({ done: 1, total: 2, percent: 50 });

    // tasks change afterwards: snapshot (and exposed progress) stay the same
    await TaskModel.updateMany({ weeklyPlanId: w1._id }, { $set: { status: "done" } });
    await seedTask(w1._id, "2026-01-07", "done");
    await TaskModel.deleteOne({ _id: t1._id });
    setClock(() => new Date(2026, 1, 1));

    const again = await call(plan.GET, { id: w1._id.toString() });
    expect(again.body.snapshot).toEqual(first.body.snapshot);
    expect(again.body.progress).toEqual(first.body.progress);
    const list = await call(plans.GET, { path: "/api/weekly-plans" });
    expect(list.body.find((p: { id: string }) => p.id === w1._id.toString()).snapshot).toEqual(first.body.snapshot);
    expect((await WeeklyPlanModel.findById(w1._id).lean())?.snapshot).toEqual(stored);
  });

  it("list endpoint snapshots only ended plans", async () => {
    const { w1, w2 } = await seedTwoWeeks();
    await seedTask(w2._id, "2026-01-13", "done");
    setClock(() => new Date(2026, 0, 13));

    const res = await call(plans.GET, { path: "/api/weekly-plans" });
    const byId = new Map(res.body.map((p: { id: string }) => [p.id, p]));
    expect(byId.get(w1._id.toString())).toMatchObject({ snapshot: { done: 0, total: 0, percent: null } });
    expect(byId.get(w2._id.toString())).not.toHaveProperty("snapshot");
    expect((await WeeklyPlanModel.findById(w2._id).lean())?.snapshot).toBeUndefined();
  });
});

import mongoose from "mongoose";
import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { runWithUser } from "@/lib/auth/context";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { GoalModel } from "./Goal";
import { TaskModel } from "./Task";
import { WeeklyPlanModel } from "./WeeklyPlan";

beforeAll(startTestMongo);
afterEach(clearTestMongo);
afterAll(stopTestMongo);
// Goal/WeeklyPlan/Task are owner-scoped: model tests run as one user (userId is filled in by the scope plugin).
aroundEach((runTest) => runWithUser("65a000000000000000000001", runTest));

async function createGoal() {
  return GoalModel.create({ title: "2026 목표", year: 2026 });
}

async function createWeeklyPlan() {
  const goal = await createGoal();
  return WeeklyPlanModel.create({
    goalId: goal._id,
    title: "1주차",
    startDate: "2026-01-05",
    endDate: "2026-01-11",
  });
}

describe("Goal model", () => {
  it("saves title and year with timestamps", async () => {
    const goal = await createGoal();
    expect(goal.title).toBe("2026 목표");
    expect(goal.year).toBe(2026);
    expect(goal.createdAt).toBeInstanceOf(Date);
  });

  it("rejects an empty title", async () => {
    await expect(GoalModel.create({ title: "   ", year: 2026 })).rejects.toBeInstanceOf(
      mongoose.Error.ValidationError,
    );
  });
});

describe("WeeklyPlan model", () => {
  it("throws ValidationError when saved without goalId", async () => {
    const plan = new WeeklyPlanModel({ title: "1주차", startDate: "2026-01-05", endDate: "2026-01-11" });
    const error = await plan.save().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(mongoose.Error.ValidationError);
    expect((error as mongoose.Error.ValidationError).errors.goalId).toBeDefined();
  });

  it("rejects invalid date strings", async () => {
    const goal = await createGoal();
    await expect(
      WeeklyPlanModel.create({ goalId: goal._id, title: "x", startDate: "2026-13-40", endDate: "2026-01-11" }),
    ).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
  });

  it("stores an optional snapshot", async () => {
    const plan = await createWeeklyPlan();
    expect(plan.snapshot).toBeUndefined();
    plan.snapshot = { done: 1, total: 4, percent: 25, capturedAt: new Date() };
    await plan.save();
    const reloaded = await WeeklyPlanModel.findById(plan._id).lean();
    expect(reloaded?.snapshot).toMatchObject({ done: 1, total: 4, percent: 25 });
  });
});

describe("Task model", () => {
  it("throws ValidationError when saved without weeklyPlanId", async () => {
    const task = new TaskModel({ title: "할 일", dueDate: "2026-01-06" });
    const error = await task.save().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(mongoose.Error.ValidationError);
    expect((error as mongoose.Error.ValidationError).errors.weeklyPlanId).toBeDefined();
  });

  it("defaults status to 'todo' and order to 0", async () => {
    const plan = await createWeeklyPlan();
    const task = await TaskModel.create({ weeklyPlanId: plan._id, title: "할 일", dueDate: "2026-01-06" });
    expect(task.status).toBe("todo");
    expect(task.order).toBe(0);
  });

  it("rejects a status outside the enum", async () => {
    const plan = await createWeeklyPlan();
    const task = new TaskModel({ weeklyPlanId: plan._id, title: "할 일", dueDate: "2026-01-06" });
    task.set("status", "archived");
    await expect(task.save()).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
  });

  it("rejects an invalid dueDate", async () => {
    const plan = await createWeeklyPlan();
    await expect(
      TaskModel.create({ weeklyPlanId: plan._id, title: "할 일", dueDate: "2026-02-30" }),
    ).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
  });

  it("accepts carried_over with carriedOverFromId", async () => {
    const plan = await createWeeklyPlan();
    const original = await TaskModel.create({ weeklyPlanId: plan._id, title: "원본", dueDate: "2026-01-06" });
    const copy = await TaskModel.create({
      weeklyPlanId: plan._id,
      title: "원본",
      dueDate: "2026-01-07",
      carriedOverFromId: original._id,
    });
    original.status = "carried_over";
    await original.save();
    expect(original.status).toBe("carried_over");
    expect(copy.carriedOverFromId?.toString()).toBe(original._id.toString());
  });
});

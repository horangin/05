import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import * as goal from "../goals/[id]/route";
import * as plan from "../weekly-plans/[id]/route";
import { MISSING_ID, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(clearTestMongo);
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

/** Full dump of every collection, used to prove that a rejected request changed nothing. */
async function dump() {
  const [goals, plans, tasks] = await Promise.all([
    GoalModel.find().sort({ _id: 1 }).lean(),
    WeeklyPlanModel.find().sort({ _id: 1 }).lean(),
    TaskModel.find().sort({ _id: 1 }).lean(),
  ]);
  return JSON.stringify({ goals, plans, tasks });
}

async function seedTree() {
  const source = await seedGoal(2026, "원본 목표");
  const target = await seedGoal(2026, "대상 목표");
  const p1 = await seedPlan(source._id, "2026-03-02", "2026-03-08", "1주차");
  const p2 = await seedPlan(source._id, "2026-03-09", "2026-03-15", "2주차");
  const t1 = await seedTask(p1._id, "2026-03-03");
  const t2 = await seedTask(p1._id, "2026-03-04", "done");
  const t3 = await seedTask(p2._id, "2026-03-10");
  const other = await seedPlan(target._id, "2026-03-02", "2026-03-08", "대상 1주차");
  const untouched = await seedTask(other._id, "2026-03-05");
  return { source, target, p1, p2, t1, t2, t3, other, untouched };
}

function deleteGoal(id: string, query = "") {
  return call(goal.DELETE, { method: "DELETE", id, path: `/api/goals/${id}${query}` });
}

function deletePlan(id: string, query = "") {
  return call(plan.DELETE, { method: "DELETE", id, path: `/api/weekly-plans/${id}${query}` });
}

describe("DELETE /api/goals/:id with mode", () => {
  it("mode=cascade deletes the goal, its weekly plans and their tasks only", async () => {
    const { source, target, p1, p2, other, untouched } = await seedTree();
    const res = await deleteGoal(source._id.toString(), "?mode=cascade");
    expect(res.status).toBe(204);
    expect(await GoalModel.exists({ _id: source._id })).toBeNull();
    expect(await WeeklyPlanModel.countDocuments({ _id: { $in: [p1._id, p2._id] } })).toBe(0);
    expect(await TaskModel.countDocuments({ weeklyPlanId: { $in: [p1._id, p2._id] } })).toBe(0);
    expect(await GoalModel.exists({ _id: target._id })).not.toBeNull();
    expect(await WeeklyPlanModel.exists({ _id: other._id })).not.toBeNull();
    expect(await TaskModel.exists({ _id: untouched._id })).not.toBeNull();
  });

  it("mode=detach&targetId=X reassigns every weekly plan (with its tasks) to goal X", async () => {
    const { source, target, p1, p2 } = await seedTree();
    const res = await deleteGoal(source._id.toString(), `?mode=detach&targetId=${target._id.toString()}`);
    expect(res.status).toBe(204);
    expect(await GoalModel.exists({ _id: source._id })).toBeNull();
    const moved = await WeeklyPlanModel.find({ _id: { $in: [p1._id, p2._id] } }).lean();
    expect(moved.map((p) => p.goalId.toString())).toEqual([target._id.toString(), target._id.toString()]);
    expect(await TaskModel.countDocuments({ weeklyPlanId: { $in: [p1._id, p2._id] } })).toBe(3);
  });

  it("mode on a goal without plans just deletes it", async () => {
    const g = await seedGoal();
    expect((await deleteGoal(g._id.toString(), "?mode=cascade")).status).toBe(204);
    expect(await GoalModel.exists({ _id: g._id })).toBeNull();
  });

  it("without mode keeps the 409 HAS_WEEKLY_PLANS rule with the child count", async () => {
    const { source } = await seedTree();
    const before = await dump();
    const res = await deleteGoal(source._id.toString());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HAS_WEEKLY_PLANS");
    expect(res.body.error.details).toEqual({ weeklyPlanCount: 2 });
    expect(await dump()).toBe(before);
  });

  it.each([
    ["detach without targetId", () => "?mode=detach", 400, "VALIDATION_ERROR"],
    ["targetId without detach", (ids: Ids) => `?mode=cascade&targetId=${ids.target}`, 400, "VALIDATION_ERROR"],
    ["targetId without mode", (ids: Ids) => `?targetId=${ids.target}`, 400, "VALIDATION_ERROR"],
    ["unknown mode", () => "?mode=purge", 400, "VALIDATION_ERROR"],
    ["malformed targetId", () => "?mode=detach&targetId=zz", 400, "VALIDATION_ERROR"],
    ["targetId is itself", (ids: Ids) => `?mode=detach&targetId=${ids.source}`, 400, "TARGET_IS_SELF"],
    ["targetId does not exist", () => `?mode=detach&targetId=${MISSING_ID}`, 404, "NOT_FOUND"],
  ])("%s => %i %s and no document changes", async (_name, query, status, code) => {
    const { source, target } = await seedTree();
    const before = await dump();
    const res = await deleteGoal(source._id.toString(), query({ source: source._id.toString(), target: target._id.toString() }));
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(await dump()).toBe(before);
  });

  it("unknown goal with a valid mode => 404", async () => {
    expect((await deleteGoal(MISSING_ID, "?mode=cascade")).status).toBe(404);
  });
});

interface Ids {
  source: string;
  target: string;
}

describe("DELETE /api/weekly-plans/:id with mode", () => {
  it("mode=cascade deletes the plan and its tasks only", async () => {
    const { p1, p2, t3, untouched } = await seedTree();
    const res = await deletePlan(p1._id.toString(), "?mode=cascade");
    expect(res.status).toBe(204);
    expect(await WeeklyPlanModel.exists({ _id: p1._id })).toBeNull();
    expect(await TaskModel.countDocuments({ weeklyPlanId: p1._id })).toBe(0);
    expect(await WeeklyPlanModel.exists({ _id: p2._id })).not.toBeNull();
    expect(await TaskModel.exists({ _id: t3._id })).not.toBeNull();
    expect(await TaskModel.exists({ _id: untouched._id })).not.toBeNull();
  });

  it("mode=detach&targetId=X moves every task to plan X (other goal allowed) when due dates fit X's period", async () => {
    const { p1, t1, t2, other } = await seedTree();
    const res = await deletePlan(p1._id.toString(), `?mode=detach&targetId=${other._id.toString()}`);
    expect(res.status).toBe(204);
    expect(await WeeklyPlanModel.exists({ _id: p1._id })).toBeNull();
    const moved = await TaskModel.find({ _id: { $in: [t1._id, t2._id] } }).lean();
    expect(moved.map((t) => t.weeklyPlanId.toString())).toEqual([other._id.toString(), other._id.toString()]);
    expect(moved.map((t) => t.status)).toEqual(["todo", "done"]);
    expect(await TaskModel.countDocuments({ weeklyPlanId: other._id })).toBe(3);
  });

  it("detach to a plan whose period does not contain every due date => 422 TASKS_OUT_OF_TARGET_RANGE, nothing changes", async () => {
    const { p1, p2, t1, t2 } = await seedTree();
    const before = await dump();
    const res = await deletePlan(p1._id.toString(), `?mode=detach&targetId=${p2._id.toString()}`);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("TASKS_OUT_OF_TARGET_RANGE");
    expect(res.body.error.details.taskIds.sort()).toEqual([t1._id.toString(), t2._id.toString()].sort());
    expect(res.body.error.details).toMatchObject({ startDate: "2026-03-09", endDate: "2026-03-15" });
    expect(await dump()).toBe(before);
  });

  it("without mode keeps the 409 HAS_TASKS rule with the child count", async () => {
    const { p1 } = await seedTree();
    const before = await dump();
    const res = await deletePlan(p1._id.toString());
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("HAS_TASKS");
    expect(res.body.error.details).toEqual({ taskCount: 2 });
    expect(await dump()).toBe(before);
  });

  it.each([
    ["detach without targetId", () => "?mode=detach", 400, "VALIDATION_ERROR"],
    ["targetId without detach", (ids: Ids) => `?mode=cascade&targetId=${ids.target}`, 400, "VALIDATION_ERROR"],
    ["targetId is itself", (ids: Ids) => `?mode=detach&targetId=${ids.source}`, 400, "TARGET_IS_SELF"],
    ["targetId does not exist", () => `?mode=detach&targetId=${MISSING_ID}`, 404, "NOT_FOUND"],
  ])("%s => %i %s and no document changes", async (_name, query, status, code) => {
    const { p1, other } = await seedTree();
    const before = await dump();
    const res = await deletePlan(p1._id.toString(), query({ source: p1._id.toString(), target: other._id.toString() }));
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    expect(await dump()).toBe(before);
  });
});

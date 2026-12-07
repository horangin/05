import mongoose, { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as goals from "@/app/api/goals/route";
import * as tasks from "@/app/api/tasks/route";
import * as plans from "@/app/api/weekly-plans/route";
import { USER_A, USER_B, call, ensureTestUser, seedGoal, seedPlan, seedTask, type TestUser } from "@/app/api/__tests__/helpers";
import { runWithUser } from "@/lib/auth/context";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { UserModel } from "@/models/User";
import { UserScopeError } from "@/models/userScope";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import {
  COLLECTIONS,
  LOGIN_FIRST_HINT,
  MigrationError,
  assignUserId,
  findTargetUser,
  maskMongoUri,
  redactUri,
  verifyOwnerIntegrity,
} from "./assign-user-id.mts";

beforeAll(startTestMongo);
afterEach(clearTestMongo);
afterAll(stopTestMongo);

const connection = () => mongoose.connection;

/** Inserts documents exactly as they were stored before AUTH-002: no userId (or an explicit null). */
async function seedLegacy() {
  const goal = new Types.ObjectId();
  const plan = new Types.ObjectId();
  const now = new Date();
  await GoalModel.collection.insertMany([
    { _id: goal, title: "레거시 목표", year: 2026, createdAt: now, updatedAt: now },
    { _id: new Types.ObjectId(), title: "레거시 목표 null", year: 2026, userId: null, createdAt: now, updatedAt: now },
  ]);
  await WeeklyPlanModel.collection.insertOne({
    _id: plan,
    goalId: goal,
    title: "레거시 주간",
    startDate: "2026-01-05",
    endDate: "2026-01-11",
    createdAt: now,
    updatedAt: now,
  });
  await TaskModel.collection.insertMany([
    { weeklyPlanId: plan, title: "레거시 할 일 1", dueDate: "2026-01-06", status: "todo", order: 0, createdAt: now, updatedAt: now },
    { weeklyPlanId: plan, title: "레거시 할 일 2", dueDate: "2026-01-07", status: "done", order: 1, userId: null, createdAt: now, updatedAt: now },
  ]);
  return { goal, plan };
}

/** B's own data (must never change) plus a document owned by an id with no User row. */
async function seedOwned() {
  const goalB = await seedGoal(2026, "B 목표", USER_B);
  const planB = await seedPlan(goalB._id, "2026-01-05", "2026-01-11", "B 주간", USER_B);
  await seedTask(planB._id, "2026-01-06", "todo", "B 할 일", USER_B);
  await GoalModel.collection.insertOne({ title: "유령 소유 목표", year: 2026, userId: new Types.ObjectId() });
  return { goalB, planB };
}

/** Raw copy of every Goal / WeeklyPlan / Task document. */
async function dumpAll() {
  const dump = async (model: { collection: { find: typeof GoalModel.collection.find } }) =>
    model.collection.find({}).sort({ _id: 1 }).toArray();
  return { goals: await dump(GoalModel), plans: await dump(WeeklyPlanModel), tasks: await dump(TaskModel) };
}

/** What `user` sees through the real API routes (session cookie -> handle() -> runWithUser). */
async function visibleTitles(user: TestUser) {
  const titles = (body: { title: string }[]) => body.map((item) => item.title).sort();
  const [g, p, t] = await Promise.all([
    call(goals.GET, { path: "/api/goals", as: user }),
    call(plans.GET, { path: "/api/weekly-plans", as: user }),
    call(tasks.GET, { path: "/api/tasks", as: user }),
  ]);
  expect([g.status, p.status, t.status]).toEqual([200, 200, 200]);
  return { goals: titles(g.body), plans: titles(p.body), tasks: titles(t.body) };
}

const LEGACY_TITLES = {
  goals: ["레거시 목표", "레거시 목표 null"],
  plans: ["레거시 주간"],
  tasks: ["레거시 할 일 1", "레거시 할 일 2"],
};

describe("collection names", () => {
  it("match the compiled app models", () => {
    expect(COLLECTIONS).toEqual({
      users: UserModel.collection.name,
      goals: GoalModel.collection.name,
      weeklyPlans: WeeklyPlanModel.collection.name,
      tasks: TaskModel.collection.name,
    });
  });
});

describe("assignUserId", () => {
  it("legacy documents are invisible to every user before the migration and visible to the target user after", async () => {
    await ensureTestUser(USER_A);
    await ensureTestUser(USER_B);
    await seedLegacy();

    // Before: fail closed. No user sees them through the API or a scoped query, and unscoped access throws.
    expect(await visibleTitles(USER_A)).toEqual({ goals: [], plans: [], tasks: [] });
    expect(await visibleTitles(USER_B)).toEqual({ goals: [], plans: [], tasks: [] });
    expect(await runWithUser(USER_A.id, () => GoalModel.countDocuments())).toBe(0);
    await expect(GoalModel.find().exec()).rejects.toBeInstanceOf(UserScopeError);

    const result = await assignUserId(connection(), { username: USER_A.username, dryRun: false });
    expect(result.user.id.equals(USER_A.id)).toBe(true);
    expect(result.counts).toEqual({
      goals: { matched: 2, modified: 2 },
      weeklyPlans: { matched: 1, modified: 1 },
      tasks: { matched: 2, modified: 2 },
    });

    expect(await visibleTitles(USER_A)).toEqual(LEGACY_TITLES);
    expect(await visibleTitles(USER_B)).toEqual({ goals: [], plans: [], tasks: [] });
    expect(await runWithUser(USER_A.id, () => TaskModel.countDocuments())).toBe(2);
  });

  it("never changes documents that already have an owner (other users included)", async () => {
    await ensureTestUser(USER_A);
    await ensureTestUser(USER_B);
    await seedOwned();
    await seedLegacy();
    const before = await dumpAll();

    await assignUserId(connection(), { username: USER_A.username, dryRun: false });

    const after = await dumpAll();
    for (const key of ["goals", "plans", "tasks"] as const) {
      const afterById = new Map(after[key].map((doc) => [String(doc._id), doc]));
      const owned = before[key].filter((doc) => doc.userId != null);
      expect(owned.length).toBeGreaterThan(0);
      for (const doc of owned) expect(afterById.get(String(doc._id))).toEqual(doc);
    }
    // Legacy documents only gained userId; every other field is untouched.
    const strip = (doc: Record<string, unknown>) => ({ ...doc, userId: undefined });
    expect(after.goals.map(strip)).toEqual(before.goals.map(strip));
    expect(after.plans.map(strip)).toEqual(before.plans.map(strip));
    expect(after.tasks.map(strip)).toEqual(before.tasks.map(strip));
    for (const docs of [after.goals, after.plans, after.tasks]) {
      expect(docs.filter((doc) => doc.userId == null)).toEqual([]);
    }
  });

  it("is idempotent: a second run changes 0 documents and leaves the same state", async () => {
    await ensureTestUser(USER_A);
    await seedLegacy();
    await assignUserId(connection(), { username: USER_A.username, dryRun: false });
    const afterFirst = await dumpAll();

    const second = await assignUserId(connection(), { username: USER_A.username, dryRun: false });
    expect(second.counts).toEqual({
      goals: { matched: 0, modified: 0 },
      weeklyPlans: { matched: 0, modified: 0 },
      tasks: { matched: 0, modified: 0 },
    });
    expect(await dumpAll()).toEqual(afterFirst);
  });

  it("resumes safely after an interrupted run (one collection already migrated)", async () => {
    await ensureTestUser(USER_A);
    await seedLegacy();
    // Simulate a run that stopped after the Task step only.
    await TaskModel.collection.updateMany({ userId: null }, { $set: { userId: USER_A.id } });

    const result = await assignUserId(connection(), { username: USER_A.username, dryRun: false });
    expect(result.counts.tasks).toEqual({ matched: 0, modified: 0 });
    expect(result.counts.goals.modified).toBe(2);
    expect(result.counts.weeklyPlans.modified).toBe(1);
    expect(await visibleTitles(USER_A)).toEqual(LEGACY_TITLES);
  });

  it("--dry-run counts the legacy documents and writes nothing", async () => {
    await ensureTestUser(USER_A);
    await seedOwned();
    await seedLegacy();
    const before = await dumpAll();

    const result = await assignUserId(connection(), { username: USER_A.username, dryRun: true });
    expect(result.dryRun).toBe(true);
    expect(result.counts).toEqual({
      goals: { matched: 2, modified: 0 },
      weeklyPlans: { matched: 1, modified: 0 },
      tasks: { matched: 2, modified: 0 },
    });
    expect(await dumpAll()).toEqual(before);
    expect(await visibleTitles(USER_A)).toEqual({ goals: [], plans: [], tasks: [] });
  });

  it("rejects an unknown user with the log-in-first hint and changes nothing", async () => {
    await ensureTestUser(USER_B);
    await seedLegacy();
    const before = await dumpAll();

    const run = assignUserId(connection(), { username: "nobody", dryRun: false });
    await expect(run).rejects.toBeInstanceOf(MigrationError);
    await expect(assignUserId(connection(), { username: "nobody", dryRun: false })).rejects.toThrow(LOGIN_FIRST_HINT);
    await expect(assignUserId(connection(), { username: "  ", dryRun: false })).rejects.toBeInstanceOf(MigrationError);
    expect(await dumpAll()).toEqual(before);
  });
});

describe("findTargetUser", () => {
  it("matches the GitHub username case-insensitively and exactly (no prefix / regex matches)", async () => {
    await UserModel.create({ githubId: 1, username: "Octo-Cat" });
    await UserModel.create({ githubId: 2, username: "a.b" });

    expect((await findTargetUser(connection(), "octo-cat")).githubId).toBe(1);
    expect((await findTargetUser(connection(), " OCTO-CAT ")).username).toBe("Octo-Cat");
    await expect(findTargetUser(connection(), "octo")).rejects.toThrow(LOGIN_FIRST_HINT);
    await expect(findTargetUser(connection(), "axb")).rejects.toThrow(LOGIN_FIRST_HINT);
    await expect(findTargetUser(connection(), ".*")).rejects.toThrow(LOGIN_FIRST_HINT);
    expect((await findTargetUser(connection(), "A.B")).githubId).toBe(2);
  });

  it("refuses usernames that differ only in case (ambiguous) and the migration then writes nothing", async () => {
    await UserModel.create({ githubId: 10, username: "Dup" });
    await UserModel.create({ githubId: 11, username: "dup" });
    await seedLegacy();
    const before = await dumpAll();

    await expect(findTargetUser(connection(), "dup")).rejects.toThrow(/여러 명.*githubId 10.*githubId 11/);
    await expect(assignUserId(connection(), { username: "DUP", dryRun: false })).rejects.toBeInstanceOf(MigrationError);
    expect(await dumpAll()).toEqual(before);
  });
});

describe("verifyOwnerIntegrity", () => {
  it("reports 0 mismatches for consistent data", async () => {
    await ensureTestUser(USER_A);
    await seedOwned();
    await seedLegacy();
    await assignUserId(connection(), { username: USER_A.username, dryRun: false });

    expect(await verifyOwnerIntegrity(connection())).toEqual({
      weeklyPlanGoal: { mismatched: 0, orphaned: 0, mismatchedSample: [] },
      taskWeeklyPlan: { mismatched: 0, orphaned: 0, mismatchedSample: [] },
    });
  });

  it("reports legacy children of another user's parent (left unchanged) and orphans", async () => {
    await ensureTestUser(USER_A);
    const { goalB, planB } = await seedOwned();
    const legacyPlan = new Types.ObjectId();
    const legacyTask = new Types.ObjectId();
    await WeeklyPlanModel.collection.insertOne({
      _id: legacyPlan,
      goalId: goalB._id,
      title: "B 목표 밑 레거시 주간",
      startDate: "2026-02-02",
      endDate: "2026-02-08",
    });
    await TaskModel.collection.insertMany([
      { _id: legacyTask, weeklyPlanId: planB._id, title: "B 주간 밑 레거시 할 일", dueDate: "2026-01-08", status: "todo" },
      { weeklyPlanId: new Types.ObjectId(), title: "부모 없는 할 일", dueDate: "2026-01-08", status: "todo" },
    ]);

    // Dry-run preview: legacy documents counted as the target user's.
    const preview = await verifyOwnerIntegrity(connection(), { assumeLegacyOwner: USER_A.id });
    expect(preview.weeklyPlanGoal).toEqual({ mismatched: 1, orphaned: 0, mismatchedSample: [legacyPlan.toString()] });
    expect(preview.taskWeeklyPlan).toEqual({ mismatched: 1, orphaned: 1, mismatchedSample: [legacyTask.toString()] });

    await assignUserId(connection(), { username: USER_A.username, dryRun: false });
    const report = await verifyOwnerIntegrity(connection());
    expect(report).toEqual(preview);

    // The parent stays B's; nothing was re-parented or re-owned.
    expect((await GoalModel.collection.findOne({ _id: goalB._id }))?.userId).toEqual(USER_B.id);
    expect((await WeeklyPlanModel.collection.findOne({ _id: legacyPlan }))?.goalId).toEqual(goalB._id);
  });
});

describe("URI masking", () => {
  it("shows only scheme and host, never credentials, path or options", () => {
    expect(maskMongoUri("mongodb+srv://me:p%40ss@cluster0.abc.mongodb.net/goal-planner?retryWrites=true")).toBe(
      "mongodb+srv://cluster0.abc.mongodb.net",
    );
    expect(maskMongoUri("mongodb://u:pw@h1:27017,h2:27018/db")).toBe("mongodb://h1:27017,h2:27018");
    expect(maskMongoUri("mongodb://127.0.0.1:27017/goal-planner")).toBe("mongodb://127.0.0.1:27017");
    expect(maskMongoUri("not a uri secret")).not.toContain("secret");
  });

  it("redacts the URI and its credentials from error messages", () => {
    const uri = "mongodb://admin:p%40ss@db.example.com/x";
    const message = redactUri(`failed ${uri}; user admin; password p@ss; raw p%40ss`, uri);
    expect(message).not.toMatch(/admin|p@ss|p%40ss/);
    expect(message).toContain("mongodb://db.example.com");
  });
});

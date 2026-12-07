import mongoose, { Schema, Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { currentUserId, runWithUser, withoutUserScope } from "@/lib/auth/context";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { GoalModel } from "./Goal";
import { TaskModel } from "./Task";
import { reuseScopedModel, UserScopeError, userScopePlugin } from "./userScope";
import { WeeklyPlanModel } from "./WeeklyPlan";

const A = new Types.ObjectId("65a000000000000000000001");
const B = new Types.ObjectId("65b000000000000000000002");

beforeAll(startTestMongo);
afterEach(clearTestMongo);
afterAll(stopTestMongo);

interface Seeded {
  goalA: Types.ObjectId;
  goalB: Types.ObjectId;
  planA: Types.ObjectId;
  taskA: Types.ObjectId;
  taskB: Types.ObjectId;
}

async function seed(): Promise<Seeded> {
  return withoutUserScope(async () => {
    const goalA = await GoalModel.create({ title: "A 목표", year: 2026, userId: A });
    const goalB = await GoalModel.create({ title: "B 목표", year: 2026, userId: B });
    const planA = await WeeklyPlanModel.create({
      goalId: goalA._id,
      title: "A 1주차",
      startDate: "2026-01-05",
      endDate: "2026-01-11",
      userId: A,
    });
    const planB = await WeeklyPlanModel.create({
      goalId: goalB._id,
      title: "B 1주차",
      startDate: "2026-01-05",
      endDate: "2026-01-11",
      userId: B,
    });
    const taskA = await TaskModel.create({ weeklyPlanId: planA._id, title: "A 할 일", dueDate: "2026-01-06", userId: A });
    const taskB = await TaskModel.create({ weeklyPlanId: planB._id, title: "B 할 일", dueDate: "2026-01-06", userId: B });
    return { goalA: goalA._id, goalB: goalB._id, planA: planA._id, taskA: taskA._id, taskB: taskB._id };
  });
}

/** Every document of the three scoped collections, read without scope. */
async function dump() {
  return withoutUserScope(async () => ({
    goals: await GoalModel.find().sort({ _id: 1 }).lean(),
    plans: await WeeklyPlanModel.find().sort({ _id: 1 }).lean(),
    tasks: await TaskModel.find().sort({ _id: 1 }).lean(),
  }));
}

describe("schema", () => {
  it.each([
    ["Goal", GoalModel],
    ["WeeklyPlan", WeeklyPlanModel],
    ["Task", TaskModel],
  ] as const)("%s has userId (ObjectId, ref User, required, indexed)", (_name, model) => {
    const path = (model.schema as Schema).path("userId");
    expect(path.instance).toBe("ObjectId");
    expect(path.options).toMatchObject({ ref: "User", required: true, index: true });
  });

  it("rejects a document without userId when written unscoped", async () => {
    await expect(withoutUserScope(() => GoalModel.create({ title: "x", year: 2026 }))).rejects.toBeInstanceOf(
      mongoose.Error.ValidationError,
    );
  });
});

describe("fail closed without a user scope", () => {
  it.each<[string, () => PromiseLike<unknown>]>([
    ["find", () => GoalModel.find().lean()],
    ["findOne", () => GoalModel.findOne().lean()],
    ["findById", () => TaskModel.findById(MISSING).lean()],
    ["exists", () => WeeklyPlanModel.exists({})],
    ["countDocuments", () => TaskModel.countDocuments()],
    ["estimatedDocumentCount", () => TaskModel.estimatedDocumentCount()],
    ["distinct", () => WeeklyPlanModel.find().distinct("_id")],
    ["aggregate", () => TaskModel.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }])],
    ["save (create)", () => GoalModel.create({ title: "x", year: 2026, userId: A })],
    ["insertMany", () => GoalModel.insertMany([{ title: "x", year: 2026, userId: A }])],
    ["updateOne", () => GoalModel.updateOne({}, { $set: { title: "x" } })],
    ["updateMany", () => TaskModel.updateMany({}, { $set: { status: "done" } })],
    ["findOneAndUpdate", () => GoalModel.findOneAndUpdate({}, { $set: { title: "x" } })],
    ["replaceOne", () => GoalModel.replaceOne({}, { title: "x", year: 2026, userId: A })],
    ["deleteOne", () => GoalModel.deleteOne({})],
    ["deleteMany", () => TaskModel.deleteMany({})],
    ["findOneAndDelete", () => GoalModel.findOneAndDelete({})],
    ["bulkWrite", () => GoalModel.bulkWrite([{ deleteMany: { filter: {} } }])],
  ])("%s throws UserScopeError and changes nothing", async (_name, run) => {
    await seed();
    const before = await dump();
    await expect(Promise.resolve().then(run)).rejects.toBeInstanceOf(UserScopeError);
    expect(await dump()).toEqual(before);
  });

  it("currentUserId is null outside runWithUser and the user's id inside", async () => {
    expect(currentUserId()).toBeNull();
    expect(await runWithUser(A, () => currentUserId()?.toString())).toBe(A.toString());
    expect(await withoutUserScope(() => currentUserId())).toBeNull();
  });

  it("runWithUser rejects an invalid user id", async () => {
    await expect(runWithUser("not-an-id", () => 1)).rejects.toThrow();
  });
});

const MISSING = "64b000000000000000000000";

describe("reads are limited to the current user", () => {
  it("find / findOne / countDocuments / distinct only see the user's documents", async () => {
    const s = await seed();
    await runWithUser(B, async () => {
      expect((await GoalModel.find().lean()).map((g) => g.title)).toEqual(["B 목표"]);
      expect(await GoalModel.findById(s.goalA).lean()).toBeNull();
      expect(await GoalModel.exists({ _id: s.goalA })).toBeNull();
      expect(await TaskModel.countDocuments()).toBe(1);
      expect(await WeeklyPlanModel.find().distinct("_id")).toHaveLength(1);
      expect(await TaskModel.findOne({ _id: s.taskA }).lean()).toBeNull();
    });
  });

  it("a userId in the caller's filter is overridden: B never sees A's documents", async () => {
    const s = await seed();
    await runWithUser(B, async () => {
      expect(await GoalModel.find({ userId: A }).lean()).toEqual(
        await GoalModel.find({ userId: B }).lean(), // both resolve to B's own goals
      );
      const titles = async (filter: Record<string, unknown>) =>
        (await GoalModel.find(filter).lean()).map((g) => g.title);
      expect(await titles({ userId: { $in: [A, B] } })).toEqual(["B 목표"]);
      expect(await titles({ userId: { $ne: B } })).toEqual(["B 목표"]);
      expect(await titles({ $or: [{ userId: A }, { userId: B }] })).toEqual(["B 목표"]);
      expect(await titles({ $or: [{ _id: s.goalA }, { year: 2026 }] })).toEqual(["B 목표"]);
      expect(await GoalModel.findOne({ _id: s.goalA, userId: A }).lean()).toBeNull();
    });
  });

  it("aggregate gets a leading $match on the user", async () => {
    await seed();
    const rows = await runWithUser(A, () => TaskModel.aggregate([{ $group: { _id: "$userId", n: { $sum: 1 } } }]));
    expect(rows).toEqual([{ _id: A, n: 1 }]);
  });

  it.each([
    ["$lookup", [{ $lookup: { from: "goals", localField: "x", foreignField: "_id", as: "g" } }]],
    ["$unionWith", [{ $unionWith: { coll: "goals" } }]],
    ["$graphLookup", [{ $graphLookup: { from: "tasks", startWith: "$x", connectFromField: "x", connectToField: "_id", as: "t" } }]],
    ["$out", [{ $out: "leak" }]],
    ["$merge", [{ $merge: { into: "leak" } }]],
    ["$facet with $lookup", [{ $facet: { a: [{ $lookup: { from: "goals", localField: "x", foreignField: "_id", as: "g" } }] } }]],
  ])("aggregate with %s (another collection) is rejected", async (_name, pipeline) => {
    await seed();
    await expect(runWithUser(A, () => TaskModel.aggregate(pipeline as mongoose.PipelineStage[]))).rejects.toBeInstanceOf(
      UserScopeError,
    );
  });

  it("estimatedDocumentCount (cannot be filtered) is rejected in a user scope", async () => {
    await expect(runWithUser(A, () => GoalModel.estimatedDocumentCount())).rejects.toBeInstanceOf(UserScopeError);
  });

  it("legacy documents without userId are invisible to every user", async () => {
    const legacy = new Types.ObjectId();
    await GoalModel.collection.insertOne({ _id: legacy, title: "레거시", year: 2026 });
    for (const user of [A, B]) {
      await runWithUser(user, async () => {
        expect(await GoalModel.find().lean()).toEqual([]);
        expect(await GoalModel.findById(legacy).lean()).toBeNull();
        expect((await GoalModel.updateOne({ _id: legacy }, { $set: { title: "x" } })).matchedCount).toBe(0);
        expect((await GoalModel.deleteOne({ _id: legacy })).deletedCount).toBe(0);
      });
    }
    expect(await withoutUserScope(() => GoalModel.findById(legacy).lean())).toMatchObject({ title: "레거시" });
  });
});

describe("writes are limited to the current user", () => {
  it("create stores the scope's userId, overriding a userId given by the caller", async () => {
    const goal = await runWithUser(A, () => GoalModel.create({ title: "x", year: 2026, userId: B }));
    expect(goal.userId.toString()).toBe(A.toString());
    expect((await withoutUserScope(() => GoalModel.findById(goal._id).lean()))?.userId.toString()).toBe(A.toString());
  });

  it("insertMany stores the scope's userId on every document", async () => {
    const docs = await runWithUser(A, () =>
      GoalModel.insertMany([
        { title: "1", year: 2026 },
        { title: "2", year: 2026, userId: B },
      ]),
    );
    const stored = await withoutUserScope(() => GoalModel.find({ _id: { $in: docs.map((d) => d._id) } }).lean());
    expect(stored.map((g) => g.userId.toString())).toEqual([A.toString(), A.toString()]);
  });

  it("updateMany / deleteMany with an empty filter only touch the user's documents", async () => {
    await seed();
    const before = await dump();
    await runWithUser(B, async () => {
      expect((await TaskModel.updateMany({}, { $set: { status: "done" } })).matchedCount).toBe(1);
      expect((await GoalModel.deleteMany({})).deletedCount).toBe(1);
    });
    const after = await dump();
    const ofA = (list: { userId: Types.ObjectId }[]) => list.filter((d) => d.userId.equals(A));
    expect(ofA(after.goals)).toEqual(ofA(before.goals));
    expect(ofA(after.tasks)).toEqual(ofA(before.tasks));
  });

  it("updateOne / findOneAndUpdate / findOneAndDelete by another user's id change nothing", async () => {
    const s = await seed();
    const before = await dump();
    await runWithUser(B, async () => {
      expect((await GoalModel.updateOne({ _id: s.goalA }, { $set: { title: "hacked" } })).matchedCount).toBe(0);
      expect(await GoalModel.findByIdAndUpdate(s.goalA, { $set: { title: "hacked" } })).toBeNull();
      expect(await TaskModel.findByIdAndDelete(s.taskA)).toBeNull();
      expect((await TaskModel.deleteOne({ _id: s.taskA })).deletedCount).toBe(0);
    });
    expect(await dump()).toEqual(before);
  });

  it.each([
    ["$set.userId", { $set: { userId: B } }],
    ["top-level userId", { userId: B }],
    ["$setOnInsert.userId", { $setOnInsert: { userId: B } }],
    ["$unset.userId", { $unset: { userId: 1 } }],
    ["$rename to userId", { $rename: { title: "userId" } }],
    ["pipeline update", [{ $set: { userId: B } }]],
  ])("updates that change userId (%s) are rejected", async (_name, update) => {
    const s = await seed();
    const before = await dump();
    await runWithUser(A, async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const u = update as any;
      // updatePipeline lets mongoose accept the array form so the plugin (not mongoose) is what rejects it.
      const options = { updatePipeline: true };
      await expect(GoalModel.updateOne({ _id: s.goalA }, u, options)).rejects.toBeInstanceOf(UserScopeError);
      await expect(GoalModel.updateMany({}, u, options)).rejects.toBeInstanceOf(UserScopeError);
      await expect(GoalModel.findOneAndUpdate({ _id: s.goalA }, u, options)).rejects.toBeInstanceOf(UserScopeError);
      await expect(GoalModel.updateOne({ _id: MISSING }, u, { ...options, upsert: true })).rejects.toBeInstanceOf(
        UserScopeError,
      );
    });
    expect(await dump()).toEqual(before);
  });

  it("an upsert without userId creates the document for the current user", async () => {
    await runWithUser(A, () =>
      GoalModel.updateOne({ title: "upserted" }, { $set: { year: 2026 } }, { upsert: true }),
    );
    const stored = await withoutUserScope(() => GoalModel.findOne({ title: "upserted" }).lean());
    expect(stored?.userId.toString()).toBe(A.toString());
  });

  it("replaceOne keeps the current user as owner and cannot reach another user's document", async () => {
    const s = await seed();
    await runWithUser(A, async () => {
      expect((await GoalModel.replaceOne({ _id: s.goalB }, { title: "x", year: 2026, userId: B })).matchedCount).toBe(0);
      await GoalModel.replaceOne({ _id: s.goalA }, { title: "replaced", year: 2027, userId: B });
    });
    const goals = await withoutUserScope(() => GoalModel.find().sort({ _id: 1 }).lean());
    expect(goals.map((g) => [g.title, g.userId.toString()])).toEqual([
      ["replaced", A.toString()],
      ["B 목표", B.toString()],
    ]);
  });

  it("saving another user's loaded document is rejected", async () => {
    const s = await seed();
    const foreign = await withoutUserScope(() => GoalModel.findById(s.goalA));
    foreign!.title = "hacked";
    await expect(runWithUser(B, () => foreign!.save())).rejects.toBeInstanceOf(UserScopeError);
    expect((await withoutUserScope(() => GoalModel.findById(s.goalA).lean()))?.title).toBe("A 목표");
  });

  it("a hydrated document forged with the current userId cannot overwrite or delete another user's document", async () => {
    const s = await seed();
    const before = await dump();
    const forged = GoalModel.hydrate({ _id: s.goalA, title: "A 목표", year: 2026, userId: B });
    forged.title = "hacked";
    await expect(runWithUser(B, () => forged.save())).rejects.toBeInstanceOf(mongoose.Error.DocumentNotFoundError);
    const forgedForDelete = GoalModel.hydrate({ _id: s.goalA, title: "A 목표", year: 2026, userId: B });
    expect((await runWithUser(B, () => forgedForDelete.deleteOne())).deletedCount).toBe(0);
    expect(await dump()).toEqual(before);
  });

  it("the owner can still save and delete its own documents", async () => {
    const s = await seed();
    await runWithUser(A, async () => {
      const goal = await GoalModel.findById(s.goalA);
      goal!.title = "수정";
      await goal!.save();
      expect((await GoalModel.findById(s.goalA).lean())?.title).toBe("수정");
      await (await TaskModel.findById(s.taskA))!.deleteOne();
      expect(await TaskModel.findById(s.taskA).lean()).toBeNull();
    });
  });

  it("bulkWrite is rejected in a user scope", async () => {
    await expect(
      runWithUser(A, () => GoalModel.bulkWrite([{ deleteMany: { filter: {} } }])),
    ).rejects.toBeInstanceOf(UserScopeError);
  });
});

describe("scope nesting", () => {
  it("runWithUser inside withoutUserScope is scoped again; withoutUserScope sees everything", async () => {
    await seed();
    await withoutUserScope(async () => {
      expect(await GoalModel.countDocuments()).toBe(2);
      expect(await runWithUser(A, () => GoalModel.countDocuments())).toBe(1);
      expect(await GoalModel.countDocuments()).toBe(2);
    });
  });

  it("concurrent scopes do not leak into each other", async () => {
    await seed();
    const [a, b] = await Promise.all([
      runWithUser(A, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return (await GoalModel.find().lean()).map((g) => g.title);
      }),
      runWithUser(B, async () => (await GoalModel.find().lean()).map((g) => g.title)),
    ]);
    expect(a).toEqual(["A 목표"]);
    expect(b).toEqual(["B 목표"]);
  });
});

describe("reuseScopedModel (hot reload)", () => {
  it("drops a stale model compiled without the plugin and reuses a scoped one", () => {
    const stale = new Schema({ userId: { type: Schema.Types.ObjectId, required: true } });
    mongoose.model("ScopeReuseProbe", stale);
    expect(reuseScopedModel("ScopeReuseProbe")).toBeUndefined();
    expect(mongoose.models.ScopeReuseProbe).toBeUndefined();

    const scoped = new Schema({ userId: { type: Schema.Types.ObjectId, required: true } });
    scoped.plugin(userScopePlugin);
    const model = mongoose.model("ScopeReuseProbe", scoped);
    expect(reuseScopedModel("ScopeReuseProbe")).toBe(model);
    mongoose.deleteModel("ScopeReuseProbe");
  });
});

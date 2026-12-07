import { afterAll, afterEach, aroundEach, beforeAll, describe, expect, it } from "vitest";
import { withoutUserScope } from "@/lib/auth/context";
import { setClock } from "@/lib/clock";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import * as dashboard from "../dashboard/route";
import * as goals from "../goals/route";
import * as goalById from "../goals/[id]/route";
import { USER_A, call, seedGoal, seedPlan, seedTask } from "./helpers";

beforeAll(startTestMongo);
afterEach(async () => {
  setClock(null);
  await clearTestMongo();
});
afterAll(stopTestMongo);
// Direct model reads/writes in test bodies inspect the whole DB; routes still run in their own user scope.
aroundEach((runTest) => withoutUserScope(runTest));

/**
 * Goal 운동(2026): w1 ended with a stored snapshot that differs from its live tasks, w2 ended without snapshot,
 * w3 still open. Goal 독서(2026) has one open plan. Goal of 2025 must be excluded.
 */
async function seed() {
  const run = await seedGoal(2026, "운동");
  const read = await seedGoal(2026, "독서");
  const old = await seedGoal(2025, "작년");

  const w1 = await seedPlan(run._id, "2026-01-05", "2026-01-11", "1주차");
  await seedTask(w1._id, "2026-01-05", "done");
  await seedTask(w1._id, "2026-01-06", "done");
  await seedTask(w1._id, "2026-01-07", "done");
  await seedTask(w1._id, "2026-01-08", "carried_over");
  // live is 3/4 = 75, but the stored snapshot (frozen earlier) says 1/4 = 25
  await WeeklyPlanModel.updateOne(
    { _id: w1._id },
    { $set: { snapshot: { done: 1, total: 4, percent: 25, capturedAt: new Date(2026, 0, 12) } } },
  );

  const w2 = await seedPlan(run._id, "2026-01-12", "2026-01-18", "2주차");
  const original = await seedTask(w2._id, "2026-01-13", "carried_over");
  await seedTask(w2._id, "2026-01-14", "carried_over");
  await seedTask(w2._id, "2026-01-15", "done");

  const w3 = await seedPlan(run._id, "2026-01-19", "2026-01-25", "3주차");
  // copy produced by a carry-over: linked through carriedOverFromId, status todo (not counted as carry-over)
  await TaskModel.create({
    weeklyPlanId: w3._id,
    title: "이월본",
    dueDate: "2026-01-20",
    status: "todo",
    carriedOverFromId: original._id,
    userId: USER_A.id,
  });
  await seedTask(w3._id, "2026-01-21", "done");

  const r1 = await seedPlan(read._id, "2026-01-10", "2026-01-30", "독서 1");
  const lastYear = await seedPlan(old._id, "2025-03-02", "2025-03-08", "작년 주차");
  await seedTask(lastYear._id, "2025-03-03", "carried_over");

  return { run, read, w1, w2, w3, r1 };
}

describe("GET /api/dashboard", () => {
  it("returns per-goal weekly series (snapshot for ended weeks), weekly comparison and carry-over totals", async () => {
    const { run, read, w1, w2, w3, r1 } = await seed();
    setClock(() => new Date(2026, 0, 20, 9));

    const res = await call(dashboard.GET, { path: "/api/dashboard?year=2026" });
    expect(res.status).toBe(200);
    expect(res.body.year).toBe(2026);
    expect(res.body.goals.map((g: { title: string }) => g.title)).toEqual(["운동", "독서"]);

    const [runGoal, readGoal] = res.body.goals;
    expect(runGoal.id).toBe(run._id.toString());
    expect(runGoal.series.map((p: { weeklyPlanId: string }) => p.weeklyPlanId)).toEqual([
      w1._id.toString(),
      w2._id.toString(),
      w3._id.toString(),
    ]);
    // w1: stored snapshot wins over live 3/4
    expect(runGoal.series[0]).toMatchObject({
      title: "1주차",
      progress: { done: 1, total: 4, percent: 25, empty: false },
      fromSnapshot: true,
      carriedOver: 1,
    });
    // w2: ended, frozen on this read: 1 done of 3
    expect(runGoal.series[1]).toMatchObject({
      progress: { done: 1, total: 3, percent: 33, empty: false },
      fromSnapshot: true,
      carriedOver: 2,
    });
    expect((await WeeklyPlanModel.findById(w2._id).lean())?.snapshot).toMatchObject({ done: 1, total: 3 });
    // w3: open => live 1/2
    expect(runGoal.series[2]).toMatchObject({
      progress: { done: 1, total: 2, percent: 50, empty: false },
      fromSnapshot: false,
      carriedOver: 0,
    });
    // goal total = (1+1+1)/(4+3+2) = 3/9 = 33
    expect(runGoal.progress).toEqual({ done: 3, total: 9, percent: 33, empty: false });
    expect(runGoal.carriedOver).toBe(3);

    expect(readGoal.id).toBe(read._id.toString());
    expect(readGoal.series).toHaveLength(1);
    expect(readGoal.series[0]).toMatchObject({
      weeklyPlanId: r1._id.toString(),
      progress: { done: 0, total: 0, percent: null, empty: true },
      fromSnapshot: false,
    });
    expect(readGoal.progress).toEqual({ done: 0, total: 0, percent: null, empty: true });

    // weekly comparison: every plan of the year's goals, ordered by startDate, with its goal title
    expect(res.body.weeks.map((w: { title: string; goalTitle: string }) => `${w.goalTitle}/${w.title}`)).toEqual([
      "운동/1주차",
      "독서/독서 1",
      "운동/2주차",
      "운동/3주차",
    ]);
    // carried_over originals only (3), the 2025 goal's carried_over task and the linked copy are not counted
    expect(res.body.carryOver).toEqual({ total: 3 });
  });

  it("/api/goals reports the same snapshot-aware goal progress as the dashboard (snapshot 1/4 vs live 3/4)", async () => {
    const { run, read } = await seed();
    setClock(() => new Date(2026, 0, 20, 9));

    // /api/goals first: it is the first read of ended w2, so it freezes w2's snapshot itself
    const goalsRes = await call(goals.GET, { path: "/api/goals?year=2026" });
    const dashRes = await call(dashboard.GET, { path: "/api/dashboard?year=2026" });
    const oneGoal = await call(goalById.GET, { id: run._id.toString() });

    const byId = (list: { id: string; progress: unknown }[], id: string) => list.find((g) => g.id === id)!.progress;
    // w1 snapshot 1/4 (live 3/4) + w2 frozen 1/3 + w3 live 1/2 => 3/9 = 33, not the live 5/9 = 56
    expect(byId(goalsRes.body, run._id.toString())).toEqual({ done: 3, total: 9, percent: 33, empty: false });
    for (const id of [run._id.toString(), read._id.toString()]) {
      expect(byId(goalsRes.body, id)).toEqual(byId(dashRes.body.goals, id));
    }
    expect(oneGoal.body.progress).toEqual(byId(dashRes.body.goals, run._id.toString()));
    expect((await WeeklyPlanModel.findById(dashRes.body.goals[0].series[1].weeklyPlanId).lean())?.snapshot).toMatchObject({
      done: 1,
      total: 3,
    });
  });

  it("returns empty lists and zero carry-over for a year without goals", async () => {
    await seed();
    const res = await call(dashboard.GET, { path: "/api/dashboard?year=2030" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ year: 2030, goals: [], weeks: [], carryOver: { total: 0 } });
  });

  it("defaults to the clock's year", async () => {
    setClock(() => new Date(2025, 5, 1));
    await seed();
    const res = await call(dashboard.GET, { path: "/api/dashboard" });
    expect(res.body.year).toBe(2025);
    expect(res.body.goals.map((g: { title: string }) => g.title)).toEqual(["작년"]);
    expect(res.body.carryOver.total).toBe(1);
  });

  it("rejects a bad year => 400 VALIDATION_ERROR", async () => {
    const res = await call(dashboard.GET, { path: "/api/dashboard?year=26" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});

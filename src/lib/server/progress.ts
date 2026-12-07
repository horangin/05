import { Types } from "mongoose";
import { calculateProgress, sumProgress } from "@/lib/progress";
import { resolvePlanProgress, type EffectiveProgress, type PlanForSnapshot } from "@/lib/server/snapshot";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Progress } from "@/types";

const EMPTY = calculateProgress(0, 0);

/**
 * Live progress per weekly plan, computed with a single $group aggregation over tasks.
 * Every task (including carried_over) counts in total; only done counts in done.
 */
async function getLivePlanProgressMap(planIds: readonly Types.ObjectId[]): Promise<Map<string, Progress>> {
  const map = new Map<string, Progress>(planIds.map((id) => [id.toString(), EMPTY]));
  if (planIds.length === 0) return map;

  const rows = await TaskModel.aggregate<{ _id: Types.ObjectId; done: number; total: number }>([
    { $match: { weeklyPlanId: { $in: planIds } } },
    {
      $group: {
        _id: "$weeklyPlanId",
        total: { $sum: 1 },
        done: { $sum: { $cond: [{ $eq: ["$status", "done"] }, 1, 0] } },
      },
    },
  ]);
  for (const row of rows) map.set(row._id.toString(), calculateProgress(row.done, row.total));
  return map;
}

/**
 * Effective progress per weekly plan: the single source every server path (weekly plans, goals, task status
 * response, dashboard) exposes. Open plans report live progress; ended plans (endDate < today) report their
 * snapshot, which is frozen from the live value on the first read (see resolvePlanProgress).
 */
export async function getEffectivePlanProgressMap(
  plans: readonly PlanForSnapshot[],
): Promise<Map<string, EffectiveProgress>> {
  return resolvePlanProgress(plans, await getLivePlanProgressMap(plans.map((plan) => plan._id)));
}

/**
 * Goal achievement = sum of done / sum of total over the effective progress of every weekly plan of the goal
 * (weighted by task count, not an average of plan percentages).
 */
export async function getGoalProgressMap(goalIds: readonly Types.ObjectId[]): Promise<Map<string, Progress>> {
  const map = new Map<string, Progress>(goalIds.map((id) => [id.toString(), EMPTY]));
  if (goalIds.length === 0) return map;

  const plans = await WeeklyPlanModel.find({ goalId: { $in: goalIds } }, { goalId: 1, endDate: 1, snapshot: 1 }).lean<
    (PlanForSnapshot & { goalId: Types.ObjectId })[]
  >();
  const planProgress = await getEffectivePlanProgressMap(plans);

  const byGoal = new Map<string, Progress[]>();
  for (const plan of plans) {
    const key = plan.goalId.toString();
    const list = byGoal.get(key) ?? [];
    list.push(planProgress.get(plan._id.toString())!.progress);
    byGoal.set(key, list);
  }
  for (const [goalId, progresses] of byGoal) map.set(goalId, sumProgress(progresses));
  return map;
}

export async function getPlanProgress(planId: Types.ObjectId): Promise<Progress> {
  const plan = await WeeklyPlanModel.findById(planId, { endDate: 1, snapshot: 1 }).lean<PlanForSnapshot>();
  if (!plan) return EMPTY;
  return (await getEffectivePlanProgressMap([plan])).get(plan._id.toString())!.progress;
}

export async function getGoalProgress(goalId: Types.ObjectId): Promise<Progress> {
  return (await getGoalProgressMap([goalId])).get(goalId.toString()) ?? EMPTY;
}

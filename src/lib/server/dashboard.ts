import type { Types } from "mongoose";
import { z } from "zod";
import { getToday } from "@/lib/clock";
import { sumProgress } from "@/lib/progress";
import { getEffectivePlanProgressMap } from "@/lib/server/progress";
import type { SnapshotLean } from "@/lib/server/snapshot";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Dashboard, DashboardWeek } from "@/types";

export const dashboardQuerySchema = z.object({
  year: z
    .string()
    .regex(/^\d{4}$/, "year 는 4자리 숫자여야 합니다.")
    .transform(Number)
    .optional(),
});

interface GoalLean {
  _id: Types.ObjectId;
  title: string;
  year: number;
}

interface PlanLean {
  _id: Types.ObjectId;
  goalId: Types.ObjectId;
  title: string;
  startDate: string;
  endDate: string;
  snapshot?: SnapshotLean | null;
}

/**
 * Dashboard of one year (default: the clock's year). Plan progress goes through getEffectivePlanProgressMap, so ended
 * plans report their snapshot. Carry-over counts tasks in status carried_over, i.e. the originals left in the
 * week they could not be finished in (each carry-over produces exactly one such original).
 */
export async function getDashboard(query: z.infer<typeof dashboardQuerySchema>): Promise<Dashboard> {
  const year = query.year ?? Number(getToday().slice(0, 4));
  const goals = await GoalModel.find({ year }, { title: 1, year: 1 }).sort({ createdAt: 1 }).lean<GoalLean[]>();
  const plans = await WeeklyPlanModel.find({ goalId: { $in: goals.map((goal) => goal._id) } })
    .sort({ startDate: 1, createdAt: 1 })
    .lean<PlanLean[]>();
  const planIds = plans.map((plan) => plan._id);

  const [effective, carriedRows] = await Promise.all([
    getEffectivePlanProgressMap(plans),
    TaskModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { weeklyPlanId: { $in: planIds }, status: "carried_over" } },
      { $group: { _id: "$weeklyPlanId", count: { $sum: 1 } } },
    ]),
  ]);
  const carriedByPlan = new Map(carriedRows.map((row) => [row._id.toString(), row.count]));
  const goalTitle = new Map(goals.map((goal) => [goal._id.toString(), goal.title]));

  const weeks: DashboardWeek[] = plans.map((plan) => {
    const { progress, snapshot } = effective.get(plan._id.toString())!;
    return {
      weeklyPlanId: plan._id.toString(),
      goalId: plan.goalId.toString(),
      goalTitle: goalTitle.get(plan.goalId.toString())!,
      title: plan.title,
      startDate: plan.startDate,
      endDate: plan.endDate,
      progress,
      fromSnapshot: snapshot !== undefined,
      carriedOver: carriedByPlan.get(plan._id.toString()) ?? 0,
    };
  });

  return {
    year,
    goals: goals.map((goal) => {
      const series = weeks.filter((week) => week.goalId === goal._id.toString());
      return {
        id: goal._id.toString(),
        title: goal.title,
        year: goal.year,
        progress: sumProgress(series.map((week) => week.progress)),
        series,
        carriedOver: series.reduce((sum, week) => sum + week.carriedOver, 0),
      };
    }),
    weeks,
    carryOver: { total: weeks.reduce((sum, week) => sum + week.carriedOver, 0) },
  };
}

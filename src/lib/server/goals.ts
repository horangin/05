import { Types } from "mongoose";
import { z } from "zod";
import { ApiError, nonEmptyPatch, notFound, targetIsSelf, titleSchema, type DeleteOptions } from "@/lib/api";
import { getGoalProgress, getGoalProgressMap } from "@/lib/server/progress";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Goal, Progress } from "@/types";

const yearSchema = z.number().int().min(1900).max(9999);

export const createGoalSchema = z.strictObject({ title: titleSchema, year: yearSchema });

export const updateGoalSchema = z
  .strictObject({ title: titleSchema.optional(), year: yearSchema.optional() })
  .refine(nonEmptyPatch, "수정할 필드가 없습니다.");

export const listGoalsQuerySchema = z.object({
  year: z
    .string()
    .regex(/^\d{4}$/, "year 는 4자리 숫자여야 합니다.")
    .transform(Number)
    .optional(),
});

export type GoalWithProgress = Goal & { progress: Progress };

interface GoalLean {
  _id: Types.ObjectId;
  title: string;
  year: number;
  createdAt: Date;
  updatedAt: Date;
}

function toGoal(doc: GoalLean, progress: Progress): GoalWithProgress {
  return {
    id: doc._id.toString(),
    title: doc.title,
    year: doc.year,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    progress,
  };
}

export async function listGoals(query: z.infer<typeof listGoalsQuerySchema>): Promise<GoalWithProgress[]> {
  const filter = query.year === undefined ? {} : { year: query.year };
  const goals = await GoalModel.find(filter).sort({ year: 1, createdAt: 1 }).lean<GoalLean[]>();
  const progress = await getGoalProgressMap(goals.map((goal) => goal._id));
  return goals.map((goal) => toGoal(goal, progress.get(goal._id.toString())!));
}

export async function getGoal(id: string): Promise<GoalWithProgress> {
  const goal = await GoalModel.findById(id).lean<GoalLean>();
  if (!goal) throw notFound("1년 목표");
  return toGoal(goal, await getGoalProgress(goal._id));
}

export async function createGoal(input: z.infer<typeof createGoalSchema>): Promise<GoalWithProgress> {
  const goal = await GoalModel.create(input);
  return getGoal(goal._id.toString());
}

export async function updateGoal(id: string, input: z.infer<typeof updateGoalSchema>): Promise<GoalWithProgress> {
  const updated = await GoalModel.findByIdAndUpdate(id, { $set: input }, { runValidators: true }).lean();
  if (!updated) throw notFound("1년 목표");
  return getGoal(id);
}

/**
 * Deletes a goal. With weekly plans attached: no mode => 409 (P0 rule), cascade => plans and their tasks are
 * deleted too, detach => plans are reassigned to `targetId`. Every check runs before the first write, so a
 * rejected request leaves every document unchanged.
 */
export async function deleteGoal(id: string, options: DeleteOptions = {}): Promise<void> {
  if (!(await GoalModel.exists({ _id: id }))) throw notFound("1년 목표");
  if (options.mode === "detach") {
    if (options.targetId === id) throw targetIsSelf();
    if (!(await GoalModel.exists({ _id: options.targetId }))) throw notFound("이동할 1년 목표");
  }

  const planIds = await WeeklyPlanModel.find({ goalId: id }).distinct("_id");
  if (planIds.length > 0) {
    if (options.mode === undefined) {
      throw new ApiError(
        409,
        "HAS_WEEKLY_PLANS",
        `연결된 주간 계획이 ${planIds.length}개 있어 1년 목표를 삭제할 수 없습니다. 주간 계획을 먼저 삭제하세요.`,
        { weeklyPlanCount: planIds.length },
      );
    }
    if (options.mode === "cascade") {
      // Children first, so an interrupted cascade never leaves orphaned tasks or plans.
      await TaskModel.deleteMany({ weeklyPlanId: { $in: planIds } });
      await WeeklyPlanModel.deleteMany({ _id: { $in: planIds } });
    } else {
      await WeeklyPlanModel.updateMany({ _id: { $in: planIds } }, { $set: { goalId: options.targetId } });
    }
  }
  await GoalModel.deleteOne({ _id: id });
}

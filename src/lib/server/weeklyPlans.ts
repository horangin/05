import { Types } from "mongoose";
import { z } from "zod";
import {
  ApiError,
  dateStringSchema,
  nonEmptyPatch,
  notFound,
  objectIdSchema,
  targetIsSelf,
  titleSchema,
  type DeleteOptions,
} from "@/lib/api";
import { getEffectivePlanProgressMap } from "@/lib/server/progress";
import type { EffectiveProgress, SnapshotLean } from "@/lib/server/snapshot";
import { isValidRange } from "@/lib/validation";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Progress, WeeklyPlan } from "@/types";

export const createWeeklyPlanSchema = z.strictObject({
  goalId: objectIdSchema,
  title: titleSchema,
  startDate: dateStringSchema,
  endDate: dateStringSchema,
});

export const updateWeeklyPlanSchema = z
  .strictObject({
    goalId: objectIdSchema.optional(),
    title: titleSchema.optional(),
    startDate: dateStringSchema.optional(),
    endDate: dateStringSchema.optional(),
  })
  .refine(nonEmptyPatch, "수정할 필드가 없습니다.");

export const listWeeklyPlansQuerySchema = z
  .object({
    goalId: objectIdSchema.optional(),
    from: dateStringSchema.optional(),
    to: dateStringSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from 은 to 보다 늦을 수 없습니다.", path: ["from"] });

export type WeeklyPlanWithProgress = WeeklyPlan & { progress: Progress };

interface WeeklyPlanLean {
  _id: Types.ObjectId;
  goalId: Types.ObjectId;
  title: string;
  startDate: string;
  endDate: string;
  snapshot?: SnapshotLean | null;
  createdAt: Date;
  updatedAt: Date;
}

function toWeeklyPlan(doc: WeeklyPlanLean, { progress, snapshot }: EffectiveProgress): WeeklyPlanWithProgress {
  return {
    id: doc._id.toString(),
    goalId: doc.goalId.toString(),
    title: doc.title,
    startDate: doc.startDate,
    endDate: doc.endDate,
    ...(snapshot ? { snapshot } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    progress,
  };
}

function assertRange(startDate: string, endDate: string): void {
  if (!isValidRange(startDate, endDate)) {
    throw new ApiError(400, "INVALID_DATE_RANGE", "시작일은 종료일보다 늦을 수 없습니다.", { startDate, endDate });
  }
}

async function assertGoalExists(goalId: string): Promise<void> {
  if (!(await GoalModel.exists({ _id: goalId }))) throw notFound("1년 목표");
}

export async function listWeeklyPlans(
  query: z.infer<typeof listWeeklyPlansQuerySchema>,
): Promise<WeeklyPlanWithProgress[]> {
  const filter: Record<string, unknown> = {};
  if (query.goalId) filter.goalId = query.goalId;
  // Overlap filter: plan [startDate, endDate] intersects [from, to].
  if (query.to) filter.startDate = { $lte: query.to };
  if (query.from) filter.endDate = { $gte: query.from };

  const plans = await WeeklyPlanModel.find(filter).sort({ startDate: 1, createdAt: 1 }).lean<WeeklyPlanLean[]>();
  const progress = await getEffectivePlanProgressMap(plans);
  return plans.map((plan) => toWeeklyPlan(plan, progress.get(plan._id.toString())!));
}

export async function getWeeklyPlan(id: string): Promise<WeeklyPlanWithProgress> {
  const plan = await WeeklyPlanModel.findById(id).lean<WeeklyPlanLean>();
  if (!plan) throw notFound("주간 계획");
  const progress = await getEffectivePlanProgressMap([plan]);
  return toWeeklyPlan(plan, progress.get(plan._id.toString())!);
}

export async function createWeeklyPlan(
  input: z.infer<typeof createWeeklyPlanSchema>,
): Promise<WeeklyPlanWithProgress> {
  assertRange(input.startDate, input.endDate);
  await assertGoalExists(input.goalId);
  const plan = await WeeklyPlanModel.create(input);
  return getWeeklyPlan(plan._id.toString());
}

export async function updateWeeklyPlan(
  id: string,
  input: z.infer<typeof updateWeeklyPlanSchema>,
): Promise<WeeklyPlanWithProgress> {
  const current = await WeeklyPlanModel.findById(id).lean<WeeklyPlanLean>();
  if (!current) throw notFound("주간 계획");

  const startDate = input.startDate ?? current.startDate;
  const endDate = input.endDate ?? current.endDate;
  assertRange(startDate, endDate);
  if (input.goalId) await assertGoalExists(input.goalId);

  const outOfRange = await TaskModel.find(
    { weeklyPlanId: current._id, $or: [{ dueDate: { $lt: startDate } }, { dueDate: { $gt: endDate } }] },
    { _id: 1 },
  ).lean();
  if (outOfRange.length > 0) {
    throw new ApiError(
      409,
      "OUT_OF_RANGE_TASKS",
      `변경할 기간을 벗어나는 할 일이 ${outOfRange.length}개 있습니다. 해당 할 일의 마감일을 먼저 조정하세요.`,
      { taskIds: outOfRange.map((task) => task._id.toString()) },
    );
  }

  await WeeklyPlanModel.updateOne({ _id: id }, { $set: input }, { runValidators: true });
  return getWeeklyPlan(id);
}

/**
 * Deletes a weekly plan. With tasks attached: no mode => 409 (P0 rule), cascade => tasks are deleted too,
 * detach => tasks move to the plan `targetId`, which must contain every task's dueDate (422 otherwise, same
 * integrity rule as task create/update). Every check runs before the first write.
 */
export async function deleteWeeklyPlan(id: string, options: DeleteOptions = {}): Promise<void> {
  if (!(await WeeklyPlanModel.exists({ _id: id }))) throw notFound("주간 계획");
  let target: { _id: Types.ObjectId; startDate: string; endDate: string } | null = null;
  if (options.mode === "detach") {
    if (options.targetId === id) throw targetIsSelf();
    target = await WeeklyPlanModel.findById(options.targetId, { startDate: 1, endDate: 1 }).lean<{
      _id: Types.ObjectId;
      startDate: string;
      endDate: string;
    }>();
    if (!target) throw notFound("이동할 주간 계획");
  }

  const taskCount = await TaskModel.countDocuments({ weeklyPlanId: id });
  if (taskCount > 0) {
    if (options.mode === undefined) {
      throw new ApiError(
        409,
        "HAS_TASKS",
        `연결된 할 일이 ${taskCount}개 있어 주간 계획을 삭제할 수 없습니다. 할 일을 먼저 삭제하세요.`,
        { taskCount },
      );
    }
    if (target) {
      const outOfRange = await TaskModel.find(
        { weeklyPlanId: id, $or: [{ dueDate: { $lt: target.startDate } }, { dueDate: { $gt: target.endDate } }] },
        { _id: 1 },
      ).lean();
      if (outOfRange.length > 0) {
        throw new ApiError(
          422,
          "TASKS_OUT_OF_TARGET_RANGE",
          `마감일이 대상 주간 계획 기간(${target.startDate} ~ ${target.endDate})을 벗어나는 할 일이 ${outOfRange.length}개 있어 이동할 수 없습니다.`,
          {
            taskIds: outOfRange.map((task) => task._id.toString()),
            startDate: target.startDate,
            endDate: target.endDate,
          },
        );
      }
      await TaskModel.updateMany({ weeklyPlanId: id }, { $set: { weeklyPlanId: target._id } });
    } else {
      await TaskModel.deleteMany({ weeklyPlanId: id });
    }
  }
  await WeeklyPlanModel.deleteOne({ _id: id });
}

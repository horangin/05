import { Types } from "mongoose";
import { z } from "zod";
import { ApiError, dateStringSchema, nonEmptyPatch, notFound, objectIdSchema, titleSchema } from "@/lib/api";
import { getGoalProgress, getPlanProgress } from "@/lib/server/progress";
import { isDateInRange } from "@/lib/validation";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import { TASK_STATUSES, type Progress, type Task, type TaskStatus } from "@/types";

/** Statuses a client may set directly. carried_over is reserved for the (P1) carry-over flow. */
export const MOVABLE_STATUSES = ["todo", "doing", "done"] as const;

export const createTaskSchema = z.strictObject({
  weeklyPlanId: objectIdSchema,
  title: titleSchema,
  dueDate: dateStringSchema,
});

// status is intentionally not accepted here: it only changes through PATCH /api/tasks/:id/status.
export const updateTaskSchema = z
  .strictObject({
    weeklyPlanId: objectIdSchema.optional(),
    title: titleSchema.optional(),
    dueDate: dateStringSchema.optional(),
  })
  .refine(nonEmptyPatch, "수정할 필드가 없습니다.");

export const updateTaskStatusSchema = z.strictObject({ status: z.enum(MOVABLE_STATUSES) });

export const listTasksQuerySchema = z
  .object({
    view: z.enum(["daily", "weekly", "yearly"]).optional(),
    date: dateStringSchema.optional(),
    weeklyPlanId: objectIdSchema.optional(),
    year: z
      .string()
      .regex(/^\d{4}$/, "year 는 4자리 숫자여야 합니다.")
      .transform(Number)
      .optional(),
    status: z.enum(TASK_STATUSES).optional(),
  })
  .superRefine((q, ctx) => {
    const required = { daily: "date", weekly: "weeklyPlanId", yearly: "year" } as const;
    if (q.view && q[required[q.view]] === undefined) {
      ctx.addIssue({
        code: "custom",
        path: [required[q.view]],
        message: `view=${q.view} 에는 ${required[q.view]} 가 필요합니다.`,
      });
    }
  });

interface TaskLean {
  _id: Types.ObjectId;
  weeklyPlanId: Types.ObjectId;
  title: string;
  dueDate: string;
  status: TaskStatus;
  carriedOverFromId?: Types.ObjectId | null;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

interface PlanLean {
  _id: Types.ObjectId;
  goalId: Types.ObjectId;
  startDate: string;
  endDate: string;
}

function toTask(doc: TaskLean): Task {
  return {
    id: doc._id.toString(),
    weeklyPlanId: doc.weeklyPlanId.toString(),
    title: doc.title,
    dueDate: doc.dueDate,
    status: doc.status,
    ...(doc.carriedOverFromId ? { carriedOverFromId: doc.carriedOverFromId.toString() } : {}),
    order: doc.order,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

async function findPlan(id: string | Types.ObjectId): Promise<PlanLean> {
  const plan = await WeeklyPlanModel.findById(id, { goalId: 1, startDate: 1, endDate: 1 }).lean<PlanLean>();
  if (!plan) throw notFound("주간 계획");
  return plan;
}

async function findTask(id: string): Promise<TaskLean> {
  const task = await TaskModel.findById(id).lean<TaskLean>();
  if (!task) throw notFound("할 일");
  return task;
}

export async function listTasks(query: z.infer<typeof listTasksQuerySchema>): Promise<Task[]> {
  const filter: Record<string, unknown> = {};
  if (query.date) filter.dueDate = query.date;
  if (query.status) filter.status = query.status;

  const planIds: Types.ObjectId[][] = [];
  if (query.weeklyPlanId) planIds.push([new Types.ObjectId(query.weeklyPlanId)]);
  if (query.year !== undefined) {
    const goalIds = await GoalModel.find({ year: query.year }).distinct("_id");
    planIds.push(await WeeklyPlanModel.find({ goalId: { $in: goalIds } }).distinct("_id"));
  }
  if (planIds.length > 0) filter.weeklyPlanId = { $in: intersect(planIds) };

  const tasks = await TaskModel.find(filter).sort({ dueDate: 1, order: 1, createdAt: 1 }).lean<TaskLean[]>();
  return tasks.map(toTask);
}

function intersect(lists: Types.ObjectId[][]): Types.ObjectId[] {
  const [first, ...rest] = lists;
  return first.filter((id) => rest.every((list) => list.some((other) => other.equals(id))));
}

export async function getTask(id: string): Promise<Task> {
  return toTask(await findTask(id));
}

export async function createTask(input: z.infer<typeof createTaskSchema>): Promise<Task> {
  const plan = await findPlan(input.weeklyPlanId);
  if (!isDateInRange(input.dueDate, plan.startDate, plan.endDate)) {
    throw new ApiError(
      400,
      "DUE_DATE_OUT_OF_RANGE",
      `마감일은 주간 계획 기간(${plan.startDate} ~ ${plan.endDate}) 안이어야 합니다.`,
      { startDate: plan.startDate, endDate: plan.endDate },
    );
  }
  const task = await TaskModel.create({ ...input, status: "todo" });
  return getTask(task._id.toString());
}

export async function updateTask(id: string, input: z.infer<typeof updateTaskSchema>): Promise<Task> {
  const task = await findTask(id);
  const plan = await findPlan(input.weeklyPlanId ?? task.weeklyPlanId);
  const dueDate = input.dueDate ?? task.dueDate;

  if (!isDateInRange(dueDate, plan.startDate, plan.endDate)) {
    const suggested = await WeeklyPlanModel.findOne(
      { goalId: plan.goalId, _id: { $ne: plan._id }, startDate: { $lte: dueDate }, endDate: { $gte: dueDate } },
      { _id: 1 },
    )
      .sort({ startDate: 1 })
      .lean();
    if (suggested) {
      throw new ApiError(
        409,
        "SUGGEST_WEEKLY_PLAN",
        "마감일이 현재 주간 계획 기간을 벗어납니다. 해당 날짜가 속한 주간 계획으로 변경하세요.",
        { dueDate, suggestedWeeklyPlanId: suggested._id.toString() },
      );
    }
    throw new ApiError(
      422,
      "NO_PLAN_FOR_DATE",
      "해당 마감일이 속한 주간 계획이 없어 저장할 수 없습니다. 주간 계획을 먼저 만드세요.",
      { dueDate },
    );
  }

  await TaskModel.updateOne({ _id: id }, { $set: input }, { runValidators: true });
  return getTask(id);
}

export interface TaskStatusResult {
  task: Task;
  weeklyPlanProgress: Progress;
  goalProgress: Progress;
}

export async function updateTaskStatus(
  id: string,
  input: z.infer<typeof updateTaskStatusSchema>,
): Promise<TaskStatusResult> {
  const task = await findTask(id);
  if (task.status === "carried_over") {
    throw new ApiError(409, "TASK_CARRIED_OVER", "이월된 할 일은 상태를 변경할 수 없습니다.");
  }
  await TaskModel.updateOne({ _id: id }, { $set: { status: input.status } }, { runValidators: true });
  const plan = await findPlan(task.weeklyPlanId);
  const [updated, weeklyPlanProgress, goalProgress] = await Promise.all([
    getTask(id),
    getPlanProgress(plan._id),
    getGoalProgress(plan.goalId),
  ]);
  return { task: updated, weeklyPlanProgress, goalProgress };
}

export async function deleteTask(id: string): Promise<void> {
  const result = await TaskModel.deleteOne({ _id: id });
  if (result.deletedCount === 0) throw notFound("할 일");
}

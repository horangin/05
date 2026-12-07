import { Types } from "mongoose";
import { z } from "zod";
import { ApiError, dateStringSchema, notFound, objectIdSchema } from "@/lib/api";
import { addDays } from "@/lib/date";
import { getTask } from "@/lib/server/tasks";
import { TaskModel } from "@/models/Task";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Task, TaskStatus } from "@/types";

export const CARRY_OVER_TARGETS = ["next-day", "next-week"] as const;
export type CarryOverTarget = (typeof CARRY_OVER_TARGETS)[number];

/** Only unfinished tasks are carried over; done (and already carried_over) tasks are never touched. */
const CARRYABLE_STATUSES: readonly TaskStatus[] = ["todo", "doing"];

const TARGET_OFFSET_DAYS: Record<CarryOverTarget, number> = { "next-day": 1, "next-week": 7 };

export const carryOverSchema = z
  .strictObject({
    target: z.enum(CARRY_OVER_TARGETS),
    weeklyPlanId: objectIdSchema.optional(),
    date: dateStringSchema.optional(),
    taskIds: z.array(objectIdSchema).min(1).optional(),
  })
  .refine((body) => (body.weeklyPlanId === undefined) !== (body.date === undefined), {
    message: "weeklyPlanId 또는 date 중 하나만 지정해야 합니다.",
    path: ["weeklyPlanId"],
  });

export interface CarryOverResult {
  /** Originals, now carried_over and still in their original weekly plan (target was another plan). */
  originals: Task[];
  /** New todo copies in the target period, linked through carriedOverFromId. */
  copies: Task[];
  /** Tasks whose target date is still inside their own weekly plan: only dueDate moved, status kept. */
  moved: Task[];
}

interface SourceTask {
  _id: Types.ObjectId;
  weeklyPlanId: Types.ObjectId;
  title: string;
  dueDate: string;
  status: TaskStatus;
  order: number;
}

interface CopyInput {
  weeklyPlanId: Types.ObjectId;
  title: string;
  dueDate: string;
  status: "todo";
  carriedOverFromId: Types.ObjectId;
  order: number;
}

interface MoveInput {
  _id: Types.ObjectId;
  from: string;
  to: string;
}

interface PlanLean {
  _id: Types.ObjectId;
  goalId: Types.ObjectId;
  startDate: string;
  endDate: string;
}

/**
 * Carries unfinished tasks over to the next day or the next week.
 * The target date is `dueDate + 1` (next-day) or `dueDate + 7` (next-week); the target plan is the weekly plan of
 * the same goal whose period contains it. When that is the task's own plan, the task is simply moved (dueDate only,
 * no copy, no carried_over), so finishing it can still bring that plan to 100%. Otherwise the original becomes
 * carried_over and a todo copy is created in the target plan. Every target is resolved before anything is written,
 * so a missing target plan rejects the whole request with 422 and leaves every document unchanged.
 */
export async function carryOverTasks(input: z.infer<typeof carryOverSchema>): Promise<CarryOverResult> {
  const filter: Record<string, unknown> = { status: { $in: CARRYABLE_STATUSES } };
  if (input.weeklyPlanId) {
    if (!(await WeeklyPlanModel.exists({ _id: input.weeklyPlanId }))) throw notFound("주간 계획");
    filter.weeklyPlanId = new Types.ObjectId(input.weeklyPlanId);
  }
  if (input.date) filter.dueDate = input.date;
  if (input.taskIds) filter._id = { $in: input.taskIds.map((id) => new Types.ObjectId(id)) };

  const sources = await TaskModel.find(filter).sort({ dueDate: 1, order: 1, createdAt: 1 }).lean<SourceTask[]>();
  if (sources.length === 0) return { originals: [], copies: [], moved: [] };

  const sourcePlans = await WeeklyPlanModel.find(
    { _id: { $in: sources.map((task) => task.weeklyPlanId) } },
    { goalId: 1, startDate: 1, endDate: 1 },
  ).lean<PlanLean[]>();
  const planById = new Map(sourcePlans.map((plan) => [plan._id.toString(), plan]));

  const carried: SourceTask[] = [];
  const copies: CopyInput[] = [];
  const moves: MoveInput[] = [];
  const missing: { taskId: string; dueDate: string }[] = [];
  for (const task of sources) {
    const plan = planById.get(task.weeklyPlanId.toString())!;
    const dueDate = addDays(task.dueDate, TARGET_OFFSET_DAYS[input.target]);
    const targetPlan = await findTargetPlan(plan, dueDate);
    if (!targetPlan) {
      missing.push({ taskId: task._id.toString(), dueDate });
      continue;
    }
    if (targetPlan._id.equals(plan._id)) {
      moves.push({ _id: task._id, from: task.dueDate, to: dueDate });
      continue;
    }
    carried.push(task);
    copies.push({
      weeklyPlanId: targetPlan._id,
      title: task.title,
      dueDate,
      status: "todo",
      carriedOverFromId: task._id,
      order: task.order,
    });
  }
  if (missing.length > 0) {
    throw new ApiError(
      422,
      "NO_PLAN_FOR_TARGET",
      `이월 대상 날짜가 속한 주간 계획이 없습니다 (${[...new Set(missing.map((m) => m.dueDate))].join(", ")}). 대상 기간의 주간 계획을 먼저 만드세요.`,
      { missing },
    );
  }

  const copyIds = await writeCarryOver(carried, copies, moves);

  const load = (ids: readonly Types.ObjectId[]) => Promise.all(ids.map((id) => getTask(id.toString())));
  const [originals, copyTasks, moved] = await Promise.all([
    load(carried.map((task) => task._id)),
    load(copyIds),
    load(moves.map((move) => move._id)),
  ]);
  return { originals, copies: copyTasks, moved };
}

/** Plan of the same goal containing `dueDate`; the source plan wins when it still contains the date. */
async function findTargetPlan(source: PlanLean, dueDate: string): Promise<PlanLean | null> {
  if (source.startDate <= dueDate && dueDate <= source.endDate) return source;
  return WeeklyPlanModel.findOne(
    { goalId: source.goalId, startDate: { $lte: dueDate }, endDate: { $gte: dueDate } },
    { goalId: 1, startDate: 1, endDate: 1 },
  )
    .sort({ startDate: 1, createdAt: 1 })
    .lean<PlanLean>();
}

/**
 * Inserts the copies, marks the originals carried_over, then moves the same-plan tasks' dueDate. Standalone
 * MongoDB has no transactions, so a failure (or a task changed concurrently) is compensated: copies are deleted,
 * originals restored and moved dueDates put back.
 */
async function writeCarryOver(
  sources: readonly SourceTask[],
  copies: readonly CopyInput[],
  moves: readonly MoveInput[],
): Promise<Types.ObjectId[]> {
  const ids = sources.map((task) => task._id);
  let inserted: Types.ObjectId[] = [];
  try {
    inserted = (await TaskModel.insertMany(copies)).map((doc) => doc._id);
    const updated = await TaskModel.updateMany(
      { _id: { $in: ids }, status: { $in: CARRYABLE_STATUSES } },
      { $set: { status: "carried_over" } },
    );
    let movedCount = 0;
    for (const move of moves) {
      const result = await TaskModel.updateOne(
        { _id: move._id, dueDate: move.from, status: { $in: CARRYABLE_STATUSES } },
        { $set: { dueDate: move.to } },
      );
      movedCount += result.modifiedCount;
    }
    if (updated.modifiedCount !== ids.length || movedCount !== moves.length) {
      throw new ApiError(409, "CARRY_OVER_CONFLICT", "이월 중 할 일이 변경되었습니다. 새로고침 후 다시 시도하세요.");
    }
    return inserted;
  } catch (error) {
    await TaskModel.deleteMany({ _id: { $in: inserted } });
    await Promise.all([
      ...sources.map((task) =>
        TaskModel.updateOne({ _id: task._id, status: "carried_over" }, { $set: { status: task.status } }),
      ),
      ...moves.map((move) => TaskModel.updateOne({ _id: move._id, dueDate: move.to }, { $set: { dueDate: move.from } })),
    ]);
    throw error;
  }
}

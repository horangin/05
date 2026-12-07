import type { Types } from "mongoose";
import { getNow, getToday } from "@/lib/clock";
import { calculateProgress } from "@/lib/progress";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import type { Progress, WeeklyPlanSnapshot } from "@/types";

export interface SnapshotLean {
  done: number;
  total: number;
  percent: number | null;
  capturedAt: Date;
}

export interface PlanForSnapshot {
  _id: Types.ObjectId;
  endDate: string;
  snapshot?: SnapshotLean | null;
}

export interface EffectiveProgress {
  progress: Progress;
  snapshot?: WeeklyPlanSnapshot;
}

function fromSnapshot(snapshot: SnapshotLean): EffectiveProgress {
  return {
    progress: calculateProgress(snapshot.done, snapshot.total),
    snapshot: {
      done: snapshot.done,
      total: snapshot.total,
      percent: snapshot.percent,
      capturedAt: snapshot.capturedAt.toISOString(),
    },
  };
}

/**
 * Resolves the progress to expose per plan. A plan whose endDate is before today (injectable clock)
 * gets its live progress frozen into `snapshot` on the first read; afterwards the stored snapshot is
 * returned unchanged. Open plans keep their live, aggregated progress.
 */
export async function resolvePlanProgress(
  plans: readonly PlanForSnapshot[],
  live: ReadonlyMap<string, Progress>,
): Promise<Map<string, EffectiveProgress>> {
  const today = getToday();
  const result = new Map<string, EffectiveProgress>();

  for (const plan of plans) {
    const key = plan._id.toString();
    const progress = live.get(key)!;
    if (plan.snapshot) {
      result.set(key, fromSnapshot(plan.snapshot));
      continue;
    }
    if (plan.endDate >= today) {
      result.set(key, { progress });
      continue;
    }

    const snapshot: SnapshotLean = {
      done: progress.done,
      total: progress.total,
      percent: progress.percent,
      capturedAt: getNow(),
    };
    // First write wins: a concurrent read that already stored a snapshot is never overwritten.
    const written = await WeeklyPlanModel.updateOne(
      { _id: plan._id, snapshot: { $exists: false } },
      { $set: { snapshot } },
    );
    if (written.modifiedCount === 1) {
      result.set(key, fromSnapshot(snapshot));
      continue;
    }
    const stored = await WeeklyPlanModel.findById(plan._id, { snapshot: 1 }).lean<{ snapshot?: SnapshotLean }>();
    result.set(key, stored?.snapshot ? fromSnapshot(stored.snapshot) : { progress });
  }
  return result;
}

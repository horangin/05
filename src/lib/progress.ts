import type { Progress, TaskStatus } from "@/types";

/** Builds a Progress from raw counts. total 0 => empty, percent null (not 0%). */
export function calculateProgress(done: number, total: number): Progress {
  if (total <= 0) {
    return { done: 0, total: 0, percent: null, empty: true };
  }
  return { done, total, percent: Math.round((done / total) * 100), empty: false };
}

/**
 * Progress from a list of task statuses.
 * Every task (including carried_over) counts in the denominator; only done counts in the numerator.
 */
export function progressFromStatuses(statuses: readonly TaskStatus[]): Progress {
  const done = statuses.filter((status) => status === "done").length;
  return calculateProgress(done, statuses.length);
}

/** Sums several progresses (e.g. weekly plans of a goal) into one aggregate progress. */
export function sumProgress(progresses: readonly Progress[]): Progress {
  let done = 0;
  let total = 0;
  for (const progress of progresses) {
    done += progress.done;
    total += progress.total;
  }
  return calculateProgress(done, total);
}

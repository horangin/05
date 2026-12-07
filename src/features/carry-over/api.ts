import { request } from "@/lib/http";
import type { Task } from "@/types";

export type CarryOverTarget = "next-day" | "next-week";

/** Scope of POST /api/tasks/carry-over: every unfinished task of a weekly plan or of a due date. */
export type CarryOverScope = { weeklyPlanId: string } | { date: string };

export type CarryOverInput = CarryOverScope & { target: CarryOverTarget; taskIds?: string[] };

export interface CarryOverResult {
  originals: Task[];
  copies: Task[];
  /** Tasks whose target date is still in their own weekly plan: dueDate moved, no copy. */
  moved: Task[];
}

export const carryOverApi = {
  carryOver: (input: CarryOverInput) =>
    request<CarryOverResult>("/api/tasks/carry-over", { method: "POST", body: input }),
};

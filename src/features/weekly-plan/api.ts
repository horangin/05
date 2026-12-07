import { request, toQuery } from "@/lib/http";
import type { DeleteChildrenOptions, Progress, WeeklyPlan } from "@/types";

export type WeeklyPlanWithProgress = WeeklyPlan & { progress: Progress };
export interface WeeklyPlanInput {
  goalId: string;
  title: string;
  startDate: string;
  endDate: string;
}

export const weeklyPlanApi = {
  list: (goalId?: string) => request<WeeklyPlanWithProgress[]>(`/api/weekly-plans${toQuery({ goalId })}`),
  get: (id: string) => request<WeeklyPlanWithProgress>(`/api/weekly-plans/${id}`),
  create: (input: WeeklyPlanInput) =>
    request<WeeklyPlanWithProgress>("/api/weekly-plans", { method: "POST", body: input }),
  update: (id: string, input: Partial<WeeklyPlanInput>) =>
    request<WeeklyPlanWithProgress>(`/api/weekly-plans/${id}`, { method: "PATCH", body: input }),
  remove: (id: string, options?: DeleteChildrenOptions) =>
    request<void>(`/api/weekly-plans/${id}${toQuery({ mode: options?.mode, targetId: options?.targetId })}`, {
      method: "DELETE",
    }),
};

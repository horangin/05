import { request, toQuery } from "@/lib/http";
import type { DeleteChildrenOptions, Goal, Progress } from "@/types";

export type GoalWithProgress = Goal & { progress: Progress };
export interface GoalInput {
  title: string;
  year: number;
}

export const goalApi = {
  list: (year?: number) => request<GoalWithProgress[]>(`/api/goals${toQuery({ year })}`),
  get: (id: string) => request<GoalWithProgress>(`/api/goals/${id}`),
  create: (input: GoalInput) => request<GoalWithProgress>("/api/goals", { method: "POST", body: input }),
  update: (id: string, input: Partial<GoalInput>) =>
    request<GoalWithProgress>(`/api/goals/${id}`, { method: "PATCH", body: input }),
  remove: (id: string, options?: DeleteChildrenOptions) =>
    request<void>(`/api/goals/${id}${toQuery({ mode: options?.mode, targetId: options?.targetId })}`, {
      method: "DELETE",
    }),
};

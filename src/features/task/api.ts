import { request, toQuery } from "@/lib/http";
import type { Progress, Task, TaskStatus } from "@/types";

export interface TaskCreateInput {
  weeklyPlanId: string;
  title: string;
  dueDate: string;
}
export interface TaskUpdateInput {
  weeklyPlanId?: string;
  title?: string;
  dueDate?: string;
}

/** Response of PATCH /api/tasks/:id/status: the updated task plus freshly aggregated progress. */
export interface TaskStatusResult {
  task: Task;
  weeklyPlanProgress: Progress;
  goalProgress: Progress;
}

export const taskApi = {
  listByPlan: (weeklyPlanId: string) =>
    request<Task[]>(`/api/tasks${toQuery({ view: "weekly", weeklyPlanId })}`),
  listByDate: (date: string) => request<Task[]>(`/api/tasks${toQuery({ view: "daily", date })}`),
  create: (input: TaskCreateInput) => request<Task>("/api/tasks", { method: "POST", body: input }),
  update: (id: string, input: TaskUpdateInput) =>
    request<Task>(`/api/tasks/${id}`, { method: "PATCH", body: input }),
  updateStatus: (id: string, status: Exclude<TaskStatus, "carried_over">) =>
    request<TaskStatusResult>(`/api/tasks/${id}/status`, { method: "PATCH", body: { status } }),
  remove: (id: string) => request<void>(`/api/tasks/${id}`, { method: "DELETE" }),
};

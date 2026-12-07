import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { GoalWithProgress } from "@/features/goal/api";
import { applyStatusChange, type KanbanStatus } from "@/features/kanban/status";
import { taskApi } from "@/features/task/api";
import { invalidateProgressQueries } from "@/features/task/invalidateProgress";
import type { WeeklyPlanWithProgress } from "@/features/weekly-plan/api";
import { queryKeys } from "@/lib/queryKeys";
import type { Task } from "@/types";

export const taskStatusMutationKey = ["tasks", "status"] as const;

export interface TaskStatusVariables {
  taskId: string;
  status: KanbanStatus;
}

interface Snapshot {
  previous: [QueryKey, readonly Task[] | undefined][];
}

/**
 * Changes a task's status with an optimistic update of every cached task list.
 * - onMutate: snapshot task lists, then move the card immediately
 * - onError: restore the snapshot (card goes back to its original column); `error` holds the message
 * - onSuccess: reflect the server task and the returned weekly/goal progress into cached details
 * - onSettled: invalidate tasks, weekly plans and goals so every progress bar re-aggregates
 */
export function useTaskStatusMutation() {
  const client = useQueryClient();

  return useMutation<Awaited<ReturnType<typeof taskApi.updateStatus>>, Error, TaskStatusVariables, Snapshot>({
    mutationKey: taskStatusMutationKey,
    mutationFn: ({ taskId, status }) => taskApi.updateStatus(taskId, status),
    onMutate: async ({ taskId, status }) => {
      // A refetch landing after the optimistic write would overwrite it.
      await client.cancelQueries({ queryKey: queryKeys.taskLists });
      const previous = client.getQueriesData<readonly Task[]>({ queryKey: queryKeys.taskLists });
      client.setQueriesData<readonly Task[]>({ queryKey: queryKeys.taskLists }, (tasks) =>
        tasks ? applyStatusChange(tasks, taskId, status) : tasks,
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      for (const [key, tasks] of context?.previous ?? []) client.setQueryData(key, tasks);
    },
    onSuccess: ({ task, weeklyPlanProgress, goalProgress }) => {
      client.setQueriesData<readonly Task[]>({ queryKey: queryKeys.taskLists }, (tasks) =>
        tasks?.map((item) => (item.id === task.id ? task : item)),
      );
      const plan = client.getQueryData<WeeklyPlanWithProgress>(queryKeys.weeklyPlan(task.weeklyPlanId));
      if (plan) {
        client.setQueryData<WeeklyPlanWithProgress>(queryKeys.weeklyPlan(plan.id), { ...plan, progress: weeklyPlanProgress });
        client.setQueryData<GoalWithProgress>(queryKeys.goal(plan.goalId), (goal) =>
          goal ? { ...goal, progress: goalProgress } : goal,
        );
      }
    },
    onSettled: () => {
      // While another status change is in flight, a refetch would clobber its optimistic state;
      // the last settling mutation refreshes everything.
      if (client.isMutating({ mutationKey: taskStatusMutationKey }) > 1) return;
      return invalidateProgressQueries(client);
    },
  });
}

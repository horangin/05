import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { taskApi, type TaskCreateInput, type TaskUpdateInput } from "@/features/task/api";
import { invalidateProgressQueries } from "@/features/task/invalidateProgress";
import { queryKeys } from "@/lib/queryKeys";

export function usePlanTasks(weeklyPlanId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: queryKeys.taskList({ view: "weekly", weeklyPlanId }),
    queryFn: () => taskApi.listByPlan(weeklyPlanId),
  });
}

export function useDailyTasks(date: string) {
  return useQuery({
    queryKey: queryKeys.taskList({ view: "daily", date }),
    queryFn: () => taskApi.listByDate(date),
  });
}

export function useTaskMutations() {
  const client = useQueryClient();
  const invalidate = () => invalidateProgressQueries(client);
  return {
    create: useMutation({ mutationFn: (input: TaskCreateInput) => taskApi.create(input), onSuccess: invalidate }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: TaskUpdateInput }) => taskApi.update(id, input),
      onSuccess: invalidate,
    }),
    remove: useMutation({ mutationFn: (id: string) => taskApi.remove(id), onSuccess: invalidate }),
  };
}

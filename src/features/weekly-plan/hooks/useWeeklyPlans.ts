import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { weeklyPlanApi, type WeeklyPlanInput } from "@/features/weekly-plan/api";
import { invalidateProgressQueries } from "@/features/task/invalidateProgress";
import { queryKeys } from "@/lib/queryKeys";
import type { DeleteChildrenOptions } from "@/types";

export function useWeeklyPlans(goalId?: string) {
  return useQuery({ queryKey: queryKeys.weeklyPlanList(goalId), queryFn: () => weeklyPlanApi.list(goalId) });
}

export function useWeeklyPlan(id: string) {
  return useQuery({ queryKey: queryKeys.weeklyPlan(id), queryFn: () => weeklyPlanApi.get(id) });
}

export function useWeeklyPlanMutations() {
  const client = useQueryClient();
  const invalidate = () => invalidateProgressQueries(client);
  return {
    create: useMutation({ mutationFn: (input: WeeklyPlanInput) => weeklyPlanApi.create(input), onSuccess: invalidate }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: Partial<WeeklyPlanInput> }) =>
        weeklyPlanApi.update(id, input),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: ({ id, options }: { id: string; options?: DeleteChildrenOptions }) =>
        weeklyPlanApi.remove(id, options),
      onSuccess: invalidate,
    }),
  };
}

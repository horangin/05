import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { goalApi, type GoalInput } from "@/features/goal/api";
import { queryKeys } from "@/lib/queryKeys";
import type { DeleteChildrenOptions } from "@/types";

export function useGoals(year?: number) {
  return useQuery({ queryKey: queryKeys.goalList(year), queryFn: () => goalApi.list(year) });
}

export function useGoal(id: string) {
  return useQuery({ queryKey: queryKeys.goal(id), queryFn: () => goalApi.get(id) });
}

export function useGoalMutations() {
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries({ queryKey: queryKeys.goals });
  return {
    create: useMutation({ mutationFn: (input: GoalInput) => goalApi.create(input), onSuccess: invalidate }),
    update: useMutation({
      mutationFn: ({ id, input }: { id: string; input: Partial<GoalInput> }) => goalApi.update(id, input),
      onSuccess: invalidate,
    }),
    // cascade/detach also delete or move weekly plans and tasks, so those caches are refreshed too.
    remove: useMutation({
      mutationFn: ({ id, options }: { id: string; options?: DeleteChildrenOptions }) => goalApi.remove(id, options),
      onSuccess: () =>
        Promise.all([
          invalidate(),
          client.invalidateQueries({ queryKey: queryKeys.weeklyPlans }),
          client.invalidateQueries({ queryKey: queryKeys.tasks }),
        ]),
    }),
  };
}

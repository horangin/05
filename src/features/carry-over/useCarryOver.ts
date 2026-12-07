import { useMutation, useQueryClient } from "@tanstack/react-query";
import { carryOverApi, type CarryOverInput } from "@/features/carry-over/api";
import { invalidateProgressQueries } from "@/features/task/invalidateProgress";

/** Carries tasks over, then refreshes tasks, weekly plans and goals (progress changes on both periods). */
export function useCarryOver() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CarryOverInput) => carryOverApi.carryOver(input),
    onSuccess: () => invalidateProgressQueries(client),
  });
}

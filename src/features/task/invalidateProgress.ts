import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";

/** Progress lives on goals and weekly plans, so a task change refreshes tasks, weekly plans and goals. */
export function invalidateProgressQueries(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: queryKeys.tasks }),
    client.invalidateQueries({ queryKey: queryKeys.weeklyPlans }),
    client.invalidateQueries({ queryKey: queryKeys.goals }),
  ]);
}

import { useQuery } from "@tanstack/react-query";
import { dashboardApi } from "@/features/dashboard/api";
import { queryKeys } from "@/lib/queryKeys";

/** Dashboard of a year. staleTime 0: it aggregates every goal/plan/task, so refetch whenever it is shown. */
export function useDashboard(year: number | undefined) {
  return useQuery({
    queryKey: queryKeys.dashboard(year ?? 0),
    queryFn: () => dashboardApi.get(year!),
    enabled: year !== undefined,
    staleTime: 0,
  });
}

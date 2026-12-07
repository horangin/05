import { useQuery } from "@tanstack/react-query";
import { authApi } from "@/features/auth/api";
import { queryKeys } from "@/lib/queryKeys";

/** GET /api/auth/me. `data` is the user, or null when logged out. */
export function useCurrentUser() {
  return useQuery({ queryKey: queryKeys.currentUser, queryFn: authApi.me });
}

import { request, toQuery } from "@/lib/http";
import type { Dashboard } from "@/types";

export const dashboardApi = {
  get: (year: number) => request<Dashboard>(`/api/dashboard${toQuery({ year })}`),
};

export const queryKeys = {
  currentUser: ["auth", "me"] as const,
  goals: ["goals"] as const,
  goalList: (year?: number) => ["goals", "list", { year }] as const,
  goal: (id: string) => ["goals", "detail", id] as const,
  weeklyPlans: ["weekly-plans"] as const,
  weeklyPlanList: (goalId?: string) => ["weekly-plans", "list", { goalId }] as const,
  weeklyPlan: (id: string) => ["weekly-plans", "detail", id] as const,
  dashboard: (year: number) => ["dashboard", year] as const,
  tasks: ["tasks"] as const,
  taskLists: ["tasks", "list"] as const,
  taskList: (params: Record<string, string | undefined>) => ["tasks", "list", params] as const,
};

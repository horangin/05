export const TASK_STATUSES = ["todo", "doing", "done", "carried_over"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** 'YYYY-MM-DD' calendar date string (no time zone). */
export type DateString = string;

export interface Goal {
  id: string;
  title: string;
  year: number;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyPlanSnapshot {
  done: number;
  total: number;
  percent: number | null;
  capturedAt: string;
}

export interface WeeklyPlan {
  id: string;
  goalId: string;
  title: string;
  startDate: DateString;
  endDate: DateString;
  snapshot?: WeeklyPlanSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  weeklyPlanId: string;
  title: string;
  dueDate: DateString;
  status: TaskStatus;
  carriedOverFromId?: string;
  order: number;
  createdAt: string;
  updatedAt: string;
}

export interface Progress {
  done: number;
  total: number;
  /** Rounded integer percentage; null when total is 0. */
  percent: number | null;
  /** True when there are no tasks (UI shows "할 일 없음"). */
  empty: boolean;
}

/** One weekly plan as a point of the dashboard: snapshot progress once the plan has ended, live otherwise. */
export interface DashboardWeek {
  weeklyPlanId: string;
  goalId: string;
  goalTitle: string;
  title: string;
  startDate: DateString;
  endDate: DateString;
  progress: Progress;
  /** True when progress comes from the frozen snapshot of an ended plan. */
  fromSnapshot: boolean;
  /** Tasks of this plan in status carried_over (originals moved on to a later period). */
  carriedOver: number;
}

export interface DashboardGoal {
  id: string;
  title: string;
  year: number;
  /** Sum of the series below (snapshot-aware), weighted by task count. */
  progress: Progress;
  /** The goal's weekly plans ordered by startDate (the achievement trend). */
  series: DashboardWeek[];
  carriedOver: number;
}

export interface Dashboard {
  year: number;
  goals: DashboardGoal[];
  /** Every weekly plan of the year's goals ordered by startDate (weekly comparison). */
  weeks: DashboardWeek[];
  carryOver: { total: number };
}

export type DeleteMode = "cascade" | "detach";

/** Query options of DELETE /api/goals/:id and /api/weekly-plans/:id (targetId only with detach). */
export interface DeleteChildrenOptions {
  mode: DeleteMode;
  targetId?: string;
}

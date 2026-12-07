import type { Task, TaskStatus } from "@/types";

/** Kanban columns. carried_over is not a column: it can never be set by drag and drop. */
export const KANBAN_COLUMNS = ["todo", "doing", "done"] as const;

export type KanbanStatus = (typeof KANBAN_COLUMNS)[number];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "할 일 (Todo)",
  doing: "진행 중 (Doing)",
  done: "완료 (Done)",
  carried_over: "이월됨 (Carried over)",
};

export function isKanbanStatus(value: unknown): value is KanbanStatus {
  return typeof value === "string" && (KANBAN_COLUMNS as readonly string[]).includes(value);
}

/** carried_over cards are shown separately and cannot be dragged or have their status changed. */
export function isDraggable(task: Pick<Task, "status">): boolean {
  return task.status !== "carried_over";
}

/**
 * Status a task should move to when dropped on `target`, or null when the drop is ignored
 * (no target / not a column, same column, or a carried_over card).
 */
export function resolveStatusChange(task: Pick<Task, "status">, target: unknown): KanbanStatus | null {
  if (!isDraggable(task) || !isKanbanStatus(target) || task.status === target) return null;
  return target;
}

/**
 * Returns a new task list with `taskId` moved to `status`.
 * Ignored moves (unknown task, same column, carried_over) return the input array unchanged (same reference).
 */
export function applyStatusChange(tasks: readonly Task[], taskId: string, status: KanbanStatus): readonly Task[] {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || resolveStatusChange(task, status) === null) return tasks;
  return tasks.map((item) => (item.id === taskId ? { ...item, status } : item));
}

export interface DragEndLike {
  active: { id: string | number };
  over: { id: string | number } | null;
}

/** Translates a dnd-kit drag end event into a status change, or null when the drop is ignored. */
export function statusChangeFromDragEnd(
  tasks: readonly Task[],
  event: DragEndLike,
): { taskId: string; status: KanbanStatus } | null {
  const task = tasks.find((item) => item.id === String(event.active.id));
  if (!task) return null;
  const status = resolveStatusChange(task, event.over?.id);
  return status === null ? null : { taskId: task.id, status };
}

/** Splits tasks into the three kanban columns plus the separate carried_over area. */
export function groupByColumn(tasks: readonly Task[]): Record<TaskStatus, Task[]> {
  const groups: Record<TaskStatus, Task[]> = { todo: [], doing: [], done: [], carried_over: [] };
  for (const task of tasks) groups[task.status].push(task);
  return groups;
}

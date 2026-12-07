import { describe, expect, it } from "vitest";
import {
  applyStatusChange,
  groupByColumn,
  isDraggable,
  resolveStatusChange,
  statusChangeFromDragEnd,
} from "@/features/kanban/status";
import type { Task, TaskStatus } from "@/types";

function task(id: string, status: TaskStatus): Task {
  return { id, weeklyPlanId: "p1", title: id, dueDate: "2026-03-03", status, order: 0, createdAt: "", updatedAt: "" };
}

describe("applyStatusChange", () => {
  it("moves a card todo -> doing -> done -> todo", () => {
    let tasks: readonly Task[] = [task("t1", "todo"), task("t2", "doing")];
    tasks = applyStatusChange(tasks, "t1", "doing");
    expect(tasks.find((t) => t.id === "t1")?.status).toBe("doing");
    tasks = applyStatusChange(tasks, "t1", "done");
    expect(tasks.find((t) => t.id === "t1")?.status).toBe("done");
    tasks = applyStatusChange(tasks, "t1", "todo");
    expect(tasks.find((t) => t.id === "t1")?.status).toBe("todo");
    expect(tasks.find((t) => t.id === "t2")?.status).toBe("doing");
  });

  it("does not mutate the input list", () => {
    const tasks = [task("t1", "todo")];
    const next = applyStatusChange(tasks, "t1", "done");
    expect(next).not.toBe(tasks);
    expect(tasks[0].status).toBe("todo");
  });

  it("ignores a drop on the same column (returns the same list)", () => {
    const tasks = [task("t1", "doing")];
    expect(applyStatusChange(tasks, "t1", "doing")).toBe(tasks);
  });

  it("never moves a carried_over card", () => {
    const tasks = [task("t1", "carried_over")];
    expect(applyStatusChange(tasks, "t1", "todo")).toBe(tasks);
    expect(applyStatusChange(tasks, "t1", "done")).toBe(tasks);
  });

  it("ignores unknown task ids", () => {
    const tasks = [task("t1", "todo")];
    expect(applyStatusChange(tasks, "nope", "done")).toBe(tasks);
  });
});

describe("resolveStatusChange / isDraggable", () => {
  it("only accepts kanban columns different from the current status", () => {
    expect(resolveStatusChange({ status: "todo" }, "doing")).toBe("doing");
    expect(resolveStatusChange({ status: "done" }, "todo")).toBe("todo");
    expect(resolveStatusChange({ status: "todo" }, "todo")).toBeNull();
    expect(resolveStatusChange({ status: "todo" }, "carried_over")).toBeNull();
    expect(resolveStatusChange({ status: "todo" }, undefined)).toBeNull();
    expect(resolveStatusChange({ status: "todo" }, "t2")).toBeNull();
  });

  it("carried_over cards are not draggable", () => {
    expect(isDraggable({ status: "carried_over" })).toBe(false);
    expect(isDraggable({ status: "todo" })).toBe(true);
    expect(resolveStatusChange({ status: "carried_over" }, "doing")).toBeNull();
  });
});

describe("statusChangeFromDragEnd", () => {
  const tasks = [task("t1", "todo"), task("t2", "carried_over")];

  it("returns the change for a drop on another column", () => {
    expect(statusChangeFromDragEnd(tasks, { active: { id: "t1" }, over: { id: "doing" } })).toEqual({
      taskId: "t1",
      status: "doing",
    });
  });

  it("ignores drops outside any column, on the same column, and of carried_over cards", () => {
    expect(statusChangeFromDragEnd(tasks, { active: { id: "t1" }, over: null })).toBeNull();
    expect(statusChangeFromDragEnd(tasks, { active: { id: "t1" }, over: { id: "todo" } })).toBeNull();
    expect(statusChangeFromDragEnd(tasks, { active: { id: "t2" }, over: { id: "done" } })).toBeNull();
    expect(statusChangeFromDragEnd(tasks, { active: { id: "missing" }, over: { id: "done" } })).toBeNull();
  });
});

describe("groupByColumn", () => {
  it("splits tasks into todo/doing/done and the separate carried_over area", () => {
    const groups = groupByColumn([task("a", "todo"), task("b", "done"), task("c", "carried_over"), task("d", "todo")]);
    expect(groups.todo.map((t) => t.id)).toEqual(["a", "d"]);
    expect(groups.doing).toEqual([]);
    expect(groups.done.map((t) => t.id)).toEqual(["b"]);
    expect(groups.carried_over.map((t) => t.id)).toEqual(["c"]);
  });
});

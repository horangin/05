// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTaskStatusMutation } from "@/features/kanban/useTaskStatusMutation";
import { calculateProgress } from "@/lib/progress";
import { queryKeys } from "@/lib/queryKeys";
import type { Task, TaskStatus } from "@/types";

function task(id: string, status: TaskStatus): Task {
  return { id, weeklyPlanId: "p1", title: id, dueDate: "2026-03-03", status, order: 0, createdAt: "", updatedAt: "" };
}

const weeklyKey = queryKeys.taskList({ view: "weekly", weeklyPlanId: "p1" });
const dailyKey = queryKeys.taskList({ view: "daily", date: "2026-03-03" });
const plan = { id: "p1", goalId: "g1", title: "1주차", progress: calculateProgress(0, 2) };
const goal = { id: "g1", title: "건강", year: 2026, progress: calculateProgress(0, 2) };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(weeklyKey, [task("t1", "todo"), task("t2", "doing")]);
  client.setQueryData(dailyKey, [task("t1", "todo")]);
  client.setQueryData(queryKeys.weeklyPlan("p1"), plan);
  client.setQueryData(queryKeys.goal("g1"), goal);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useTaskStatusMutation(), { wrapper });
  return { client, result };
}

/** fetch that stays pending until resolve() so the optimistic state can be observed. */
function deferredFetch() {
  let resolve: (response: Response) => void = () => undefined;
  const fn = vi.fn(() => new Promise<Response>((r) => (resolve = r)));
  vi.stubGlobal("fetch", fn);
  return {
    fn,
    respond: (status: number, body: unknown) =>
      resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })),
  };
}

const statuses = (client: QueryClient, key: readonly unknown[]) =>
  client.getQueryData<Task[]>(key)?.map((t) => `${t.id}:${t.status}`);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useTaskStatusMutation", () => {
  it("updates every cached task list optimistically and calls PATCH /api/tasks/:id/status", async () => {
    const server = deferredFetch();
    const { client, result } = setup();

    act(() => result.current.mutate({ taskId: "t1", status: "doing" }));

    await waitFor(() => expect(statuses(client, weeklyKey)).toEqual(["t1:doing", "t2:doing"]));
    expect(statuses(client, dailyKey)).toEqual(["t1:doing"]);
    expect(server.fn).toHaveBeenCalledWith(
      "/api/tasks/t1/status",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ status: "doing" }) }),
    );
    // Server has not answered yet: UI already shows the new column.
    expect(result.current.isPending).toBe(true);
    server.respond(200, {
      task: task("t1", "doing"),
      weeklyPlanProgress: calculateProgress(0, 2),
      goalProgress: calculateProgress(0, 2),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it("rolls the card back to its original column and exposes the error message when the server fails", async () => {
    const server = deferredFetch();
    const { client, result } = setup();

    act(() => result.current.mutate({ taskId: "t1", status: "done" }));
    await waitFor(() => expect(statuses(client, weeklyKey)).toEqual(["t1:done", "t2:doing"]));

    server.respond(409, { error: { code: "TASK_CARRIED_OVER", message: "이월된 할 일은 상태를 변경할 수 없습니다." } });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe("이월된 할 일은 상태를 변경할 수 없습니다.");
    expect(statuses(client, weeklyKey)).toEqual(["t1:todo", "t2:doing"]);
    expect(statuses(client, dailyKey)).toEqual(["t1:todo"]);
  });

  it("reflects the returned progress into the weekly plan and goal caches and invalidates related queries", async () => {
    const server = deferredFetch();
    const { client, result } = setup();
    const invalidate = vi.spyOn(client, "invalidateQueries");

    act(() => result.current.mutate({ taskId: "t1", status: "done" }));
    await waitFor(() => expect(server.fn).toHaveBeenCalled());
    // Invalidation refetches would hit the deferred fetch; keep them out of the way.
    server.fn.mockImplementation(() => new Promise<Response>(() => undefined));
    server.respond(200, {
      task: { ...task("t1", "done"), updatedAt: "server" },
      weeklyPlanProgress: calculateProgress(1, 2),
      goalProgress: calculateProgress(1, 5),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(client.getQueryData<typeof plan>(queryKeys.weeklyPlan("p1"))?.progress).toEqual(calculateProgress(1, 2));
    expect(client.getQueryData<typeof goal>(queryKeys.goal("g1"))?.progress).toEqual(calculateProgress(1, 5));
    expect(client.getQueryData<Task[]>(weeklyKey)?.[0].updatedAt).toBe("server");
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(expect.arrayContaining([queryKeys.tasks, queryKeys.weeklyPlans, queryKeys.goals]));
  });
});

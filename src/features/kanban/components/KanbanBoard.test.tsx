// @vitest-environment jsdom
import { KeyboardSensor, PointerSensor, type DndContextProps, type DragEndEvent } from "@dnd-kit/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KanbanBoard } from "@/features/kanban/components/KanbanBoard";
import { usePlanTasks } from "@/features/task/hooks/useTasks";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Task, TaskStatus } from "@/types";

// Capture the props DndContext receives so drops can be simulated without pointer geometry (jsdom has none).
const dnd = vi.hoisted(() => ({ props: null as DndContextProps | null }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      dnd.props = props;
      return <actual.DndContext {...props} />;
    },
  };
});

function task(id: string, title: string, status: TaskStatus): Task {
  return { id, weeklyPlanId: "p1", title, dueDate: "2026-03-03", status, order: 0, createdAt: "", updatedAt: "" };
}

const initial = [task("t1", "스쿼트", "todo"), task("t2", "러닝", "doing"), task("t3", "요가", "done"), task("t4", "수영", "carried_over")];

/** Board fed from the real task list query, as in WeekView. */
function Board() {
  const tasks = usePlanTasks("p1");
  return tasks.isSuccess ? <KanbanBoard tasks={tasks.data} emptyText="없음" /> : null;
}

function routes(patch: (id: string, status: TaskStatus) => { status: number; body: unknown }) {
  let tasks = initial;
  return mockFetch(({ method, url, body }) => {
    if (method === "GET" && url === "/api/tasks?view=weekly&weeklyPlanId=p1") return { body: tasks };
    const match = /^\/api\/tasks\/(\w+)\/status$/.exec(url);
    if (method === "PATCH" && match) {
      const status = (body as { status: TaskStatus }).status;
      const result = patch(match[1], status);
      if (result.status === 200) tasks = tasks.map((t) => (t.id === match[1] ? { ...t, status } : t));
      return result;
    }
    return undefined;
  });
}

const ok = (id: string, status: TaskStatus) => ({
  status: 200,
  body: {
    task: { ...initial.find((t) => t.id === id), status },
    weeklyPlanProgress: calculateProgress(1, 4),
    goalProgress: calculateProgress(1, 4),
  },
});

function drop(activeId: string, overId: string | null) {
  act(() => dnd.props?.onDragEnd?.({ active: { id: activeId }, over: overId ? { id: overId } : null } as DragEndEvent));
}

/** Holds PATCH responses until the returned release() so the optimistic state is observable. */
function holdPatch(fetchMock: ReturnType<typeof mockFetch>) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const route = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (input, init) => {
    if (init?.method === "PATCH") await gate;
    return route(input, init);
  });
  return () => release();
}

const column = (name: string) => screen.getByRole("region", { name });

afterEach(() => {
  dnd.props = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("KanbanBoard", () => {
  it("renders Todo/Doing/Done columns with pointer + keyboard sensors and carried_over in a separate, non-draggable area", async () => {
    routes(ok);
    renderWithClient(<Board />);

    expect(within(await screen.findByRole("region", { name: "할 일 (Todo)" })).getByText("스쿼트")).toBeInTheDocument();
    expect(within(column("진행 중 (Doing)")).getByText("러닝")).toBeInTheDocument();
    expect(within(column("완료 (Done)")).getByText("요가")).toBeInTheDocument();

    const sensors = dnd.props?.sensors?.map((descriptor) => descriptor.sensor);
    expect(sensors).toEqual(expect.arrayContaining([PointerSensor, KeyboardSensor]));

    const carried = column("이월됨 (Carried over)");
    expect(within(carried).getByText("수영")).toBeInTheDocument();
    for (const name of ["할 일 (Todo)", "진행 중 (Doing)", "완료 (Done)"]) {
      expect(within(column(name)).queryByText("수영")).not.toBeInTheDocument();
    }
    // Draggable cards have a drag handle and a status select; carried_over cards have neither.
    expect(screen.getByRole("button", { name: "스쿼트 이동" })).toHaveAttribute("aria-roledescription", "draggable");
    expect(screen.queryByRole("button", { name: "수영 이동" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "수영 상태" })).not.toBeInTheDocument();
  });

  it("moves the card immediately on drop and calls PATCH /api/tasks/:id/status", async () => {
    const fetchMock = routes(ok);
    const release = holdPatch(fetchMock);
    renderWithClient(<Board />);
    await screen.findByText("스쿼트");

    drop("t1", "doing");

    // The PATCH is still held, so the card can only be in Doing through the optimistic update.
    await waitFor(() => expect(within(column("진행 중 (Doing)")).getByText("스쿼트")).toBeInTheDocument());
    expect(within(column("할 일 (Todo)")).queryByText("스쿼트")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({ method: "PATCH", url: "/api/tasks/t1/status", body: { status: "doing" } }),
    );
    release();
    await waitFor(() => expect(within(column("진행 중 (Doing)")).getByText("스쿼트")).toBeInTheDocument());
  });

  it("rolls the card back and shows an error message when the server rejects the change", async () => {
    const fetchMock = routes(() => ({ status: 500, body: { error: { code: "INTERNAL", message: "서버 오류입니다." } } }));
    const release = holdPatch(fetchMock);
    renderWithClient(<Board />);
    await screen.findByText("러닝");

    drop("t2", "done");
    await waitFor(() => expect(within(column("완료 (Done)")).getByText("러닝")).toBeInTheDocument());

    release();
    expect(await screen.findByRole("alert")).toHaveTextContent("상태를 변경하지 못했습니다: 서버 오류입니다.");
    expect(within(column("진행 중 (Doing)")).getByText("러닝")).toBeInTheDocument();
    expect(within(column("완료 (Done)")).queryByText("러닝")).not.toBeInTheDocument();
  });

  it("ignores drops on the same column, outside the board, and of carried_over cards", async () => {
    const fetchMock = routes(ok);
    renderWithClient(<Board />);
    await screen.findByText("스쿼트");

    drop("t1", "todo");
    drop("t1", null);
    drop("t4", "done");

    expect(fetchCalls(fetchMock).filter((call) => call.method === "PATCH")).toEqual([]);
    expect(within(column("이월됨 (Carried over)")).getByText("수영")).toBeInTheDocument();
  });

  it("offers a keyboard-accessible status select per card as an alternative to dragging", async () => {
    const fetchMock = routes(ok);
    renderWithClient(<Board />);

    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "요가 상태" }), "todo");

    expect(within(column("할 일 (Todo)")).getByText("요가")).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({ method: "PATCH", url: "/api/tasks/t3/status", body: { status: "todo" } }),
    );
  });
});

// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeekView } from "@/features/weekly-plan/components/WeekView";
import { calculateProgress, progressFromStatuses, sumProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Progress, Task, TaskStatus } from "@/types";

const plan = {
  id: "p1",
  goalId: "g1",
  title: "1주차",
  startDate: "2026-03-02",
  endDate: "2026-03-08",
  progress: calculateProgress(1, 4),
  createdAt: "",
  updatedAt: "",
};

function task(id: string, title: string, status: TaskStatus): Task {
  return { id, weeklyPlanId: "p1", title, dueDate: "2026-03-03", status, order: 0, createdAt: "", updatedAt: "" };
}

const tasks = [task("t1", "스쿼트", "todo"), task("t2", "러닝", "doing"), task("t3", "요가", "done"), task("t4", "수영", "carried_over")];

function goal(progress: Progress) {
  return { id: "g1", title: "건강", year: 2026, progress, createdAt: "", updatedAt: "" };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function routes() {
  return mockFetch(({ method, url }) => {
    if (method === "GET" && url === "/api/weekly-plans/p1") return { body: plan };
    if (method === "GET" && url === "/api/tasks?view=weekly&weeklyPlanId=p1") return { body: tasks };
    if (method === "GET" && url === "/api/goals/g1") return { body: goal(calculateProgress(1, 4)) };
    if (method === "POST" && url === "/api/tasks") return { status: 201, body: tasks[0] };
    return undefined;
  });
}

describe("WeekView (/weeks/[weekId])", () => {
  it("groups the week's tasks by status and shows the weekly progress", async () => {
    routes();
    renderWithClient(<WeekView weekId="p1" />);

    expect(await screen.findByRole("progressbar", { name: "1주차 주간 진행률" })).toHaveAttribute("aria-valuenow", "25");
    expect(within(await screen.findByRole("region", { name: "할 일 (Todo)" })).getByText("스쿼트")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "진행 중 (Doing)" })).getByText("러닝")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "완료 (Done)" })).getByText("요가")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "이월됨 (Carried over)" })).getByText("수영")).toBeInTheDocument();
  });

  it("limits the create form's due date input to the plan period (min/max) and posts to the plan", async () => {
    const fetchMock = routes();
    renderWithClient(<WeekView weekId="p1" />);

    const due = await screen.findByLabelText("마감일");
    expect(due).toHaveAttribute("type", "date");
    expect(due).toHaveAttribute("min", "2026-03-02");
    expect(due).toHaveAttribute("max", "2026-03-08");
    expect((due as HTMLInputElement).value >= "2026-03-02" && (due as HTMLInputElement).value <= "2026-03-08").toBe(true);

    await userEvent.type(screen.getByLabelText("할 일 제목"), "플랭크");
    await userEvent.click(screen.getByRole("button", { name: "할 일 추가" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/tasks",
        body: { weeklyPlanId: "p1", title: "플랭크", dueDate: (due as HTMLInputElement).value },
      }),
    );
  });

  it("refreshes the weekly progress and goal achievement bars after status change, add and delete (no reload)", async () => {
    // Stateful fake server: progress is aggregated from current tasks on every read, like the real API.
    // The goal also owns another plan with 2 done of 4 tasks.
    let serverTasks = tasks.map((t) => ({ ...t }));
    const planProgress = () => progressFromStatuses(serverTasks.map((t) => t.status));
    const goalProgress = () => sumProgress([planProgress(), calculateProgress(2, 4)]);
    mockFetch(({ method, url, body }) => {
      if (method === "GET" && url === "/api/weekly-plans/p1") return { body: { ...plan, progress: planProgress() } };
      if (method === "GET" && url === "/api/goals/g1") return { body: goal(goalProgress()) };
      if (method === "GET" && url === "/api/tasks?view=weekly&weeklyPlanId=p1") return { body: serverTasks };
      if (method === "POST" && url === "/api/tasks") {
        const created = task(`t${serverTasks.length + 10}`, (body as { title: string }).title, "todo");
        serverTasks = [...serverTasks, created];
        return { status: 201, body: created };
      }
      const status = /^\/api\/tasks\/(\w+)\/status$/.exec(url);
      if (method === "PATCH" && status) {
        serverTasks = serverTasks.map((t) => (t.id === status[1] ? { ...t, ...(body as { status: TaskStatus }) } : t));
        return {
          body: {
            task: serverTasks.find((t) => t.id === status[1]),
            weeklyPlanProgress: planProgress(),
            goalProgress: goalProgress(),
          },
        };
      }
      const remove = /^\/api\/tasks\/(\w+)$/.exec(url);
      if (method === "DELETE" && remove) {
        serverTasks = serverTasks.filter((t) => t.id !== remove[1]);
        return { status: 204 };
      }
      return undefined;
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<WeekView weekId="p1" />);

    const weekly = () => screen.getByRole("progressbar", { name: "1주차 주간 진행률" });
    const goalBar = () => screen.getByRole("progressbar", { name: "건강 목표 달성률" });
    // plan 1/4 = 25%, goal (1+2)/(4+4) = 38%
    await waitFor(() => expect(goalBar()).toHaveAttribute("aria-valuenow", "38"));
    expect(weekly()).toHaveAttribute("aria-valuenow", "25");

    // status change: 스쿼트 todo -> done => plan 2/4 = 50%, goal 4/8 = 50%
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "스쿼트 상태" }), "done");
    await waitFor(() => expect(weekly()).toHaveAttribute("aria-valuenow", "50"));
    await waitFor(() => expect(goalBar()).toHaveAttribute("aria-valuenow", "50"));
    expect(within(screen.getByRole("region", { name: "완료 (Done)" })).getByText("스쿼트")).toBeInTheDocument();

    // add: plan 2/5 = 40%, goal 4/9 = 44%
    await userEvent.type(screen.getByLabelText("할 일 제목"), "플랭크");
    await userEvent.click(screen.getByRole("button", { name: "할 일 추가" }));
    await waitFor(() => expect(weekly()).toHaveAttribute("aria-valuenow", "40"));
    await waitFor(() => expect(goalBar()).toHaveAttribute("aria-valuenow", "44"));
    expect(await screen.findByText("플랭크")).toBeInTheDocument();

    // delete 러닝 (doing): plan 2/4 = 50%, goal 4/8 = 50%
    const running = within(screen.getByRole("region", { name: "진행 중 (Doing)" })).getByText("러닝").closest("li")!;
    await userEvent.click(within(running).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(weekly()).toHaveAttribute("aria-valuenow", "50"));
    await waitFor(() => expect(goalBar()).toHaveAttribute("aria-valuenow", "50"));
    expect(screen.queryByText("러닝")).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CarryOverPanel } from "@/features/carry-over/components/CarryOverPanel";
import { TodayView } from "@/features/task/components/TodayView";
import { WeekView } from "@/features/weekly-plan/components/WeekView";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Task, TaskStatus } from "@/types";

function task(id: string, status: TaskStatus, dueDate = "2026-03-03"): Task {
  return { id, weeklyPlanId: "p1", title: `할 일 ${id}`, dueDate, status, order: 0, createdAt: "", updatedAt: "" };
}

const tasks = [task("t1", "todo"), task("t2", "doing"), task("t3", "done"), task("t4", "carried_over")];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("CarryOverPanel", () => {
  it("counts only todo/doing and posts the plan scope with the chosen target", async () => {
    const fetchMock = mockFetch(({ method, url }) =>
      method === "POST" && url === "/api/tasks/carry-over"
        ? { body: { originals: [], copies: [task("c1", "todo"), task("c2", "todo")], moved: [] } }
        : undefined,
    );
    renderWithClient(<CarryOverPanel scope={{ weeklyPlanId: "p1" }} tasks={tasks} />);

    const target = screen.getByLabelText("이월 대상");
    expect(target).toHaveValue("next-week");
    await userEvent.selectOptions(target, "다음 날");
    await userEvent.click(screen.getByRole("button", { name: "미완료 2개 일괄 이월" }));

    expect(await screen.findByRole("status")).toHaveTextContent("2개를 다음 날(으)로 이월했습니다.");
    expect(fetchCalls(fetchMock)).toEqual([
      { method: "POST", url: "/api/tasks/carry-over", body: { weeklyPlanId: "p1", target: "next-day" } },
    ]);
  });

  it("reports carried-over and date-moved counts separately", async () => {
    mockFetch(({ method }) =>
      method === "POST"
        ? { body: { originals: [task("t2", "carried_over")], copies: [task("c2", "todo", "2026-03-09")], moved: [task("t1", "todo", "2026-03-04")] } }
        : undefined,
    );
    renderWithClient(<CarryOverPanel scope={{ weeklyPlanId: "p1" }} tasks={tasks} />);

    await userEvent.selectOptions(screen.getByLabelText("이월 대상"), "다음 날");
    await userEvent.click(screen.getByRole("button", { name: "미완료 2개 일괄 이월" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "1개를 다음 날(으)로 이월했습니다. 같은 주간 계획 안의 1개는 다음 날(으)로 날짜만 옮겼습니다.",
    );
  });

  it("shows only the date-moved count when every task stayed in its own plan", async () => {
    mockFetch(({ method }) =>
      method === "POST"
        ? { body: { originals: [], copies: [], moved: [task("t1", "todo", "2026-03-04"), task("t2", "doing", "2026-03-04")] } }
        : undefined,
    );
    renderWithClient(<CarryOverPanel scope={{ date: "2026-03-03" }} tasks={tasks} />);

    await userEvent.selectOptions(screen.getByLabelText("이월 대상"), "다음 날");
    await userEvent.click(screen.getByRole("button", { name: "미완료 2개 일괄 이월" }));

    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("같은 주간 계획 안의 2개는 다음 날(으)로 날짜만 옮겼습니다.");
    expect(status).not.toHaveTextContent("이월했습니다");
  });

  it("shows the API error message when no target plan exists (422)", async () => {
    mockFetch(() => ({
      status: 422,
      body: { error: { code: "NO_PLAN_FOR_TARGET", message: "이월 대상 날짜가 속한 주간 계획이 없습니다 (2026-03-10)." } },
    }));
    renderWithClient(<CarryOverPanel scope={{ date: "2026-03-03" }} tasks={tasks} />);

    await userEvent.click(screen.getByRole("button", { name: "미완료 2개 일괄 이월" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이월 대상 날짜가 속한 주간 계획이 없습니다 (2026-03-10).");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("disables the button when nothing is unfinished", () => {
    mockFetch(() => undefined);
    renderWithClient(<CarryOverPanel scope={{ weeklyPlanId: "p1" }} tasks={[task("t3", "done"), task("t4", "carried_over")]} />);
    expect(screen.getByRole("button", { name: "미완료 0개 일괄 이월" })).toBeDisabled();
  });
});

describe("carry-over wiring", () => {
  it("WeekView carries the week's unfinished tasks to the next week", async () => {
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
    const fetchMock = mockFetch(({ method, url }) => {
      if (method === "GET" && url === "/api/weekly-plans/p1") return { body: plan };
      if (method === "GET" && url === "/api/tasks?view=weekly&weeklyPlanId=p1") return { body: tasks };
      if (method === "GET" && url === "/api/goals/g1")
        return { body: { id: "g1", title: "건강", year: 2026, progress: calculateProgress(1, 4), createdAt: "", updatedAt: "" } };
      if (method === "POST" && url === "/api/tasks/carry-over") return { body: { originals: [], copies: [], moved: [] } };
      return undefined;
    });
    renderWithClient(<WeekView weekId="p1" />);

    await userEvent.click(await screen.findByRole("button", { name: "미완료 2개 일괄 이월" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/tasks/carry-over",
        body: { weeklyPlanId: "p1", target: "next-week" },
      }),
    );
  });

  it("TodayView carries the selected date's unfinished tasks", async () => {
    const fetchMock = mockFetch(({ method, url }) => {
      if (method === "GET" && url.startsWith("/api/tasks?")) return { body: [task("t1", "todo")] };
      if (method === "POST" && url === "/api/tasks/carry-over") return { body: { originals: [], copies: [], moved: [] } };
      return undefined;
    });
    renderWithClient(<TodayView initialDate="2026-03-03" />);

    await userEvent.selectOptions(await screen.findByLabelText("이월 대상"), "다음 날");
    await userEvent.click(screen.getByRole("button", { name: "미완료 1개 일괄 이월" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/tasks/carry-over",
        body: { date: "2026-03-03", target: "next-day" },
      }),
    );
  });
});

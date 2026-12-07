// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TodayView } from "@/features/task/components/TodayView";
import { todayLocal } from "@/lib/date";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Task } from "@/types";

function task(id: string, title: string, dueDate: string): Task {
  return { id, weeklyPlanId: "p1", title, dueDate, status: "todo", order: 0, createdAt: "", updatedAt: "" };
}

const byDate: Record<string, Task[]> = {
  "2026-03-03": [task("t1", "스쿼트", "2026-03-03")],
  "2026-03-04": [task("t2", "러닝", "2026-03-04")],
};

let fetchMock: ReturnType<typeof mockFetch>;

beforeEach(() => {
  fetchMock = mockFetch(({ method, url }) => {
    if (method === "GET" && url === "/api/weekly-plans") return { body: [] };
    if (method !== "GET" || !url.startsWith("/api/tasks?")) return undefined;
    const params = new URLSearchParams(url.split("?")[1]);
    expect(params.get("view")).toBe("daily");
    return { body: byDate[params.get("date") ?? ""] ?? [] };
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TodayView (/today)", () => {
  it("loads today's tasks by default", async () => {
    renderWithClient(<TodayView />);
    expect(await screen.findByRole("heading", { name: "오늘 할 일" })).toBeInTheDocument();
    await waitFor(() => expect(fetchCalls(fetchMock).map((c) => c.url)).toContain(`/api/tasks?view=daily&date=${todayLocal()}`));
  });

  it("shows tasks due on the selected date and moves between days", async () => {
    renderWithClient(<TodayView initialDate="2026-03-03" />);
    const todo = await screen.findByRole("region", { name: "할 일 (Todo)" });
    expect(within(todo).getByText("스쿼트")).toBeInTheDocument();
    expect(within(todo).getByRole("link", { name: "주간 계획 보기" })).toHaveAttribute("href", "/weeks/p1");

    await userEvent.click(screen.getByRole("button", { name: "다음 날 →" }));
    expect(await screen.findByText("러닝")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2026-03-04 할 일" })).toBeInTheDocument();
    expect(screen.queryByText("스쿼트")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "← 이전 날" }));
    await userEvent.click(screen.getByRole("button", { name: "← 이전 날" }));
    expect(await screen.findByText("2026-03-02 마감인 할 일이 없습니다.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("날짜"), { target: { value: "2026-03-04" } });
    expect(await screen.findByText("러닝")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "오늘" }));
    expect(await screen.findByRole("heading", { name: "오늘 할 일" })).toBeInTheDocument();
  });

  it("shows the day's tasks on a Todo/Doing/Done kanban and changes status with PATCH", async () => {
    let squat = byDate["2026-03-03"][0];
    const patchMock = mockFetch(({ method, url, body }) => {
      if (method === "GET" && url === "/api/tasks?view=daily&date=2026-03-03") return { body: [squat] };
      if (method === "PATCH" && url === "/api/tasks/t1/status") {
        squat = { ...squat, status: (body as { status: Task["status"] }).status };
        return { body: { task: squat, weeklyPlanProgress: calculateProgress(0, 1), goalProgress: calculateProgress(0, 1) } };
      }
      return undefined;
    });
    renderWithClient(<TodayView initialDate="2026-03-03" />);

    for (const name of ["할 일 (Todo)", "진행 중 (Doing)", "완료 (Done)"]) {
      expect(await screen.findByRole("region", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "스쿼트 이동" })).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "스쿼트 상태" }), "doing");
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "진행 중 (Doing)" })).getByText("스쿼트")).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(fetchCalls(patchMock)).toContainEqual({ method: "PATCH", url: "/api/tasks/t1/status", body: { status: "doing" } }),
    );
  });
});

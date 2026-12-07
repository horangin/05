// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskCreateForm } from "@/features/task/components/TaskCreateForm";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const plan = (id: string, title: string, startDate: string, endDate: string) => ({
  id, goalId: "g1", title, startDate, endDate, progress: calculateProgress(0, 0), createdAt: "", updatedAt: "",
});
const plans = [plan("p1", "1주차", "2026-03-02", "2026-03-08"), plan("p2", "2주차", "2026-03-09", "2026-03-15")];
const task = (id: string, title: string, weeklyPlanId: string, dueDate: string) => ({
  id, weeklyPlanId, title, dueDate, status: "todo", order: 0, createdAt: "", updatedAt: "",
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function routes() {
  return mockFetch(({ method, url }) => {
    if (method === "GET" && url === "/api/weekly-plans") return { body: plans };
    if (method === "GET" && url.includes("weeklyPlanId=p1")) return { body: [task("t1", "스쿼트", "p1", "2026-03-03")] };
    if (method === "GET" && url.includes("weeklyPlanId=p2")) return { body: [task("t2", "러닝", "p2", "2026-03-10")] };
    if (method === "POST" && url === "/api/tasks") return { status: 201, body: task("t3", "플랭크", "p2", "2026-03-11") };
    return undefined;
  });
}

describe("TaskCreateForm weekly plan link", () => {
  it("lists weekly plans, loads the selected plan's tasks, and creates the task under that plan", async () => {
    const fetchMock = routes();
    renderWithClient(<TaskCreateForm plan={plans[0]} />);

    expect(await screen.findByText("스쿼트", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("이 주간 계획에 연결된 할 일 1개")).toBeInTheDocument();

    const select = await screen.findByLabelText("주간 계획 연결");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(2));
    await userEvent.selectOptions(select, "p2");

    expect(await screen.findByText("러닝", { exact: false })).toBeInTheDocument();
    expect(screen.queryByText("스쿼트", { exact: false })).not.toBeInTheDocument();
    expect(screen.getByLabelText("마감일")).toHaveAttribute("min", "2026-03-09");
    expect(screen.getByLabelText("마감일")).toHaveAttribute("max", "2026-03-15");

    await userEvent.type(screen.getByLabelText("할 일 제목"), "플랭크");
    fireEvent.change(screen.getByLabelText("마감일"), { target: { value: "2026-03-11" } });
    await userEvent.click(screen.getByRole("button", { name: "할 일 추가" }));

    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/tasks",
        body: { weeklyPlanId: "p2", title: "플랭크", dueDate: "2026-03-11" },
      }),
    );
  });

  it("without an initial plan, preselects the plan that contains the preferred date", async () => {
    routes();
    renderWithClient(<TaskCreateForm preferredDate="2026-03-10" />);
    await waitFor(() => expect(screen.getByLabelText("주간 계획 연결")).toHaveValue("p2"));
    expect(await screen.findByText("러닝", { exact: false })).toBeInTheDocument();
  });
});

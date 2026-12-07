// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskEditForm } from "@/features/task/components/TaskEditForm";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Task } from "@/types";

const task: Task = {
  id: "t1",
  weeklyPlanId: "p1",
  title: "스쿼트",
  dueDate: "2026-03-03",
  status: "todo",
  order: 0,
  createdAt: "",
  updatedAt: "",
};

const nextPlan = {
  id: "p2",
  goalId: "g1",
  title: "2주차",
  startDate: "2026-03-09",
  endDate: "2026-03-15",
  progress: calculateProgress(0, 0),
  createdAt: "",
  updatedAt: "",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TaskEditForm", () => {
  it("shows a parent-change suggestion on 409 suggestedWeeklyPlanId and re-saves with the suggested plan", async () => {
    const suggestMessage = "마감일이 현재 주간 계획 기간을 벗어납니다. 해당 날짜가 속한 주간 계획으로 변경하세요.";
    const onDone = vi.fn();
    const fetchMock = mockFetch(({ method, url, body }) => {
      if (method === "GET" && url === "/api/weekly-plans/p2") return { body: nextPlan };
      if (method === "PATCH" && url === "/api/tasks/t1") {
        const input = body as { weeklyPlanId?: string; dueDate: string };
        if (input.weeklyPlanId === "p2") return { body: { ...task, ...input } };
        return {
          status: 409,
          body: {
            error: {
              code: "SUGGEST_WEEKLY_PLAN",
              message: suggestMessage,
              details: { dueDate: input.dueDate, suggestedWeeklyPlanId: "p2" },
            },
          },
        };
      }
      return undefined;
    });
    renderWithClient(<TaskEditForm task={task} onDone={onDone} />);

    fireEvent.change(screen.getByLabelText("마감일"), { target: { value: "2026-03-10" } });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    const suggestion = await screen.findByRole("alertdialog", { name: "상위 주간 계획 변경 제안" });
    expect(suggestion).toHaveTextContent(suggestMessage);
    expect(await within(suggestion).findByText("2주차 (2026-03-09 ~ 2026-03-15)")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();

    await userEvent.click(within(suggestion).getByRole("button", { name: "해당 주간 계획으로 연결 변경 후 저장" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(fetchCalls(fetchMock).filter((call) => call.method === "PATCH").map((call) => call.body)).toEqual([
      { title: "스쿼트", dueDate: "2026-03-10" },
      { title: "스쿼트", dueDate: "2026-03-10", weeklyPlanId: "p2" },
    ]);
  });

  it("dismisses the suggestion without saving when the user declines", async () => {
    const onDone = vi.fn();
    mockFetch(({ method }) =>
      method === "PATCH"
        ? {
            status: 409,
            body: { error: { code: "SUGGEST_WEEKLY_PLAN", message: "제안", details: { suggestedWeeklyPlanId: "p2" } } },
          }
        : { body: nextPlan },
    );
    renderWithClient(<TaskEditForm task={task} onDone={onDone} />);

    fireEvent.change(screen.getByLabelText("마감일"), { target: { value: "2026-03-10" } });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));
    const suggestion = await screen.findByRole("alertdialog");
    await userEvent.click(within(suggestion).getByRole("button", { name: "변경하지 않음" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows the cannot-save message on 422 NO_PLAN_FOR_DATE and keeps the form open", async () => {
    const message = "해당 마감일이 속한 주간 계획이 없어 저장할 수 없습니다. 주간 계획을 먼저 만드세요.";
    const onDone = vi.fn();
    mockFetch(({ method, url }) =>
      method === "PATCH" && url === "/api/tasks/t1"
        ? { status: 422, body: { error: { code: "NO_PLAN_FOR_DATE", message, details: { dueDate: "2026-12-25" } } } }
        : undefined,
    );
    renderWithClient(<TaskEditForm task={task} onDone={onDone} />);

    fireEvent.change(screen.getByLabelText("마감일"), { target: { value: "2026-12-25" } });
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("saves a title change and closes", async () => {
    const onDone = vi.fn();
    const fetchMock = mockFetch(({ method }) => (method === "PATCH" ? { body: task } : undefined));
    renderWithClient(<TaskEditForm task={task} onDone={onDone} />);

    const title = screen.getByLabelText("할 일 제목");
    await userEvent.clear(title);
    await userEvent.type(title, "런지");
    await userEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(fetchCalls(fetchMock)[0]).toEqual({
      method: "PATCH",
      url: "/api/tasks/t1",
      body: { title: "런지", dueDate: "2026-03-03" },
    });
  });
});

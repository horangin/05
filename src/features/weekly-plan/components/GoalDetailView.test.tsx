// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalDetailView } from "@/features/weekly-plan/components/GoalDetailView";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const goal = { id: "g1", title: "운동", year: 2026, progress: calculateProgress(2, 4), createdAt: "", updatedAt: "" };
const plans = [
  {
    id: "p1",
    goalId: "g1",
    title: "1주차",
    startDate: "2026-03-02",
    endDate: "2026-03-08",
    progress: calculateProgress(1, 2),
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "p2",
    goalId: "g1",
    title: "2주차",
    startDate: "2026-03-09",
    endDate: "2026-03-15",
    progress: calculateProgress(0, 0),
    createdAt: "",
    updatedAt: "",
  },
];

function routes(extra?: (method: string, url: string) => { status?: number; body?: unknown } | undefined) {
  return mockFetch(({ method, url }) => {
    const custom = extra?.(method, url);
    if (custom) return custom;
    if (method === "GET" && url === "/api/goals/g1") return { body: goal };
    if (method === "GET" && url === "/api/weekly-plans?goalId=g1") return { body: plans };
    return undefined;
  });
}

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GoalDetailView (/goals/[goalId])", () => {
  it("lists the goal's weekly plans with their period and progress", async () => {
    routes();
    renderWithClient(<GoalDetailView goalId="g1" />);

    expect(await screen.findByRole("progressbar", { name: "운동 달성률" })).toHaveAttribute("aria-valuenow", "50");
    const items = await screen.findAllByRole("listitem");
    expect(within(items[0]).getByRole("link", { name: "1주차" })).toHaveAttribute("href", "/weeks/p1");
    expect(within(items[0]).getByText("2026-03-02 ~ 2026-03-08")).toBeInTheDocument();
    expect(within(items[0]).getByRole("progressbar", { name: "1주차 진행률" })).toHaveAttribute("aria-valuenow", "50");
    expect(within(items[1]).getByText("할 일 없음")).toBeInTheDocument();
  });

  it("creates a weekly plan with title, start date and end date", async () => {
    const fetchMock = routes((method, url) =>
      method === "POST" && url === "/api/weekly-plans" ? { status: 201, body: plans[0] } : undefined,
    );
    renderWithClient(<GoalDetailView goalId="g1" />);
    await screen.findByText("1주차");

    const form = screen.getByRole("button", { name: "주간 계획 추가" }).closest("form")!;
    await userEvent.type(within(form).getByLabelText("주간 계획 제목"), "3주차");
    fireEvent.change(within(form).getByLabelText("시작일"), { target: { value: "2026-03-16" } });
    fireEvent.change(within(form).getByLabelText("종료일"), { target: { value: "2026-03-22" } });
    await userEvent.click(within(form).getByRole("button", { name: "주간 계획 추가" }));

    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "POST",
        url: "/api/weekly-plans",
        body: { goalId: "g1", title: "3주차", startDate: "2026-03-16", endDate: "2026-03-22" },
      }),
    );
  });

  it("rejects start date after end date without calling the API", async () => {
    const fetchMock = routes();
    renderWithClient(<GoalDetailView goalId="g1" />);
    await screen.findByText("1주차");

    const form = screen.getByRole("button", { name: "주간 계획 추가" }).closest("form")!;
    await userEvent.type(within(form).getByLabelText("주간 계획 제목"), "역순");
    fireEvent.change(within(form).getByLabelText("시작일"), { target: { value: "2026-03-22" } });
    fireEvent.change(within(form).getByLabelText("종료일"), { target: { value: "2026-03-16" } });
    fireEvent.submit(form);

    expect(await within(form).findByRole("alert")).toHaveTextContent("시작일은 종료일보다 늦을 수 없습니다.");
    expect(fetchCalls(fetchMock).some((call) => call.method === "POST")).toBe(false);
  });

  it("edits a weekly plan period and shows the API 409 OUT_OF_RANGE_TASKS message", async () => {
    const message = "변경할 기간을 벗어나는 할 일이 1개 있습니다. 해당 할 일의 마감일을 먼저 조정하세요.";
    const fetchMock = routes((method, url) =>
      method === "PATCH" && url === "/api/weekly-plans/p1"
        ? { status: 409, body: { error: { code: "OUT_OF_RANGE_TASKS", message, details: { taskIds: ["t1"] } } } }
        : undefined,
    );
    renderWithClient(<GoalDetailView goalId="g1" />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "수정" }));
    const dialog = screen.getByRole("dialog", { name: "주간 계획 수정" });
    fireEvent.change(within(dialog).getByLabelText("종료일"), { target: { value: "2026-03-05" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(message);
    expect(fetchCalls(fetchMock)).toContainEqual({
      method: "PATCH",
      url: "/api/weekly-plans/p1",
      body: { title: "1주차", startDate: "2026-03-02", endDate: "2026-03-05" },
    });
  });

  it("shows the API guidance message when deleting a weekly plan returns 409", async () => {
    const message = "연결된 할 일이 2개 있어 주간 계획을 삭제할 수 없습니다. 할 일을 먼저 삭제하세요.";
    routes((method, url) =>
      method === "DELETE" && url === "/api/weekly-plans/p1"
        ? { status: 409, body: { error: { code: "HAS_TASKS", message } } }
        : undefined,
    );
    renderWithClient(<GoalDetailView goalId="g1" />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "삭제" }));
    expect(await within(first).findByRole("alert")).toHaveTextContent(message);
  });

  it("after the 409 guidance, offers the warning modal and moves tasks to another plan; 422 stays in the modal", async () => {
    const message = "연결된 할 일이 2개 있어 주간 계획을 삭제할 수 없습니다. 할 일을 먼저 삭제하세요.";
    const rangeMessage = "마감일이 대상 주간 계획 기간(2026-03-09 ~ 2026-03-15)을 벗어나는 할 일이 2개 있어 이동할 수 없습니다.";
    const fetchMock = routes((method, url) => {
      if (method === "GET" && url === "/api/weekly-plans") return { body: plans };
      if (method === "DELETE" && url === "/api/weekly-plans/p1")
        return { status: 409, body: { error: { code: "HAS_TASKS", message, details: { taskCount: 2 } } } };
      if (method === "DELETE" && url === "/api/weekly-plans/p1?mode=detach&targetId=p2")
        return { status: 422, body: { error: { code: "TASKS_OUT_OF_TARGET_RANGE", message: rangeMessage } } };
      if (method === "DELETE" && url === "/api/weekly-plans/p1?mode=cascade") return { status: 204 };
      return undefined;
    });
    renderWithClient(<GoalDetailView goalId="g1" />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "삭제" }));
    expect(await within(first).findByRole("alert")).toHaveTextContent(message);
    const dialog = await screen.findByRole("dialog", { name: "'1주차' 주간 계획 삭제" });
    expect(dialog).toHaveTextContent("연결된 할 일이(가) 2개 있습니다.");

    await userEvent.click(within(dialog).getByRole("radio", { name: "다른 상위로 이동" }));
    const select = await within(dialog).findByLabelText("이동할 주간 계획");
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "대상을 선택하세요",
      "2주차 (2026-03-09 ~ 2026-03-15)",
    ]);
    await userEvent.selectOptions(select, "p2");
    await userEvent.click(within(dialog).getByRole("button", { name: "이동 후 삭제" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(rangeMessage);

    // fall back to cascade from the same modal
    await userEvent.click(within(dialog).getByRole("radio", { name: "일괄 삭제" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "모두 삭제" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "DELETE",
        url: "/api/weekly-plans/p1?mode=cascade",
        body: undefined,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

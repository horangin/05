// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GoalsView } from "@/features/goal/components/GoalsView";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const year = new Date().getFullYear();
const goals = [
  { id: "g1", title: "운동", year, progress: calculateProgress(3, 4), createdAt: "", updatedAt: "" },
  { id: "g2", title: "독서", year, progress: calculateProgress(0, 0), createdAt: "", updatedAt: "" },
];

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GoalsView (/goals)", () => {
  it("shows each goal card with a percent + ProgressBar, and '할 일 없음' when the denominator is 0", async () => {
    mockFetch(({ method, url }) => (method === "GET" && url.startsWith("/api/goals") ? { body: goals } : undefined));
    renderWithClient(<GoalsView />);

    const cards = await screen.findAllByRole("listitem");
    expect(within(cards[0]).getByText("75%")).toBeInTheDocument();
    expect(within(cards[0]).getByRole("progressbar", { name: "운동 달성률" })).toHaveAttribute("aria-valuenow", "75");
    expect(within(cards[1]).getByText("할 일 없음")).toBeInTheDocument();
  });

  it("filters by year through the API query string", async () => {
    const fetchMock = mockFetch(({ method, url }) => (method === "GET" && url.startsWith("/api/goals") ? { body: [] } : undefined));
    renderWithClient(<GoalsView />);
    await screen.findByText(/등록된 목표가 없습니다/);
    expect(fetchCalls(fetchMock)[0].url).toBe(`/api/goals?year=${year}`);

    const filter = screen.getByLabelText("연도 필터");
    await userEvent.clear(filter);
    await userEvent.type(filter, "2030");
    await waitFor(() => expect(fetchCalls(fetchMock).some((c) => c.url === "/api/goals?year=2030")).toBe(true));

    await userEvent.click(screen.getByRole("button", { name: "전체 연도 보기" }));
    await waitFor(() => expect(fetchCalls(fetchMock).some((c) => c.url === "/api/goals")).toBe(true));
  });

  it("creates, edits and deletes goals through the API", async () => {
    const fetchMock = mockFetch(({ method, url }) => {
      if (method === "GET") return { body: goals };
      if (method === "POST" && url === "/api/goals") return { status: 201, body: goals[0] };
      if (method === "PATCH" && url === "/api/goals/g1") return { body: goals[0] };
      if (method === "DELETE" && url === "/api/goals/g2") return { status: 204 };
      return undefined;
    });
    renderWithClient(<GoalsView />);
    await screen.findByText("운동");

    await userEvent.type(screen.getByLabelText("목표 제목"), "새 목표");
    await userEvent.click(screen.getByRole("button", { name: "목표 추가" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({ method: "POST", url: "/api/goals", body: { title: "새 목표", year } }),
    );

    const [first, second] = screen.getAllByRole("listitem");
    await userEvent.click(within(first).getByRole("button", { name: "수정" }));
    const dialog = screen.getByRole("dialog", { name: "목표 수정" });
    const title = within(dialog).getByLabelText("목표 제목");
    await userEvent.clear(title);
    await userEvent.type(title, "운동 3회");
    await userEvent.click(within(dialog).getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({ method: "PATCH", url: "/api/goals/g1", body: { title: "운동 3회", year } }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(within(second).getByRole("button", { name: "삭제" }));
    await waitFor(() => expect(fetchCalls(fetchMock)).toContainEqual({ method: "DELETE", url: "/api/goals/g2", body: undefined }));
  });

  it("shows the API guidance message when deleting a goal returns 409", async () => {
    const message = "연결된 주간 계획이 2개 있어 목표를 삭제할 수 없습니다.";
    mockFetch(({ method }) => {
      if (method === "GET") return { body: goals };
      if (method === "DELETE") return { status: 409, body: { error: { code: "HAS_WEEKLY_PLANS", message } } };
      return undefined;
    });
    renderWithClient(<GoalsView />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "삭제" }));
    expect(await within(first).findByRole("alert")).toHaveTextContent(message);
  });

  it("after the 409 guidance, opens a warning modal with the plan count and deletes with mode=cascade", async () => {
    const message = "연결된 주간 계획이 2개 있어 1년 목표를 삭제할 수 없습니다. 주간 계획을 먼저 삭제하세요.";
    const fetchMock = mockFetch(({ method, url }) => {
      if (method === "GET") return { body: goals };
      if (method === "DELETE" && url === "/api/goals/g1")
        return { status: 409, body: { error: { code: "HAS_WEEKLY_PLANS", message, details: { weeklyPlanCount: 2 } } } };
      if (method === "DELETE" && url === "/api/goals/g1?mode=cascade") return { status: 204 };
      return undefined;
    });
    renderWithClient(<GoalsView />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "삭제" }));
    expect(await within(first).findByRole("alert")).toHaveTextContent(message);
    const dialog = await screen.findByRole("dialog", { name: "'운동' 목표 삭제" });
    expect(dialog).toHaveTextContent("연결된 주간 계획이(가) 2개 있습니다.");
    expect(within(dialog).getByRole("radio", { name: "일괄 삭제" })).toBeChecked();

    await userEvent.click(within(dialog).getByRole("button", { name: "모두 삭제" }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({ method: "DELETE", url: "/api/goals/g1?mode=cascade", body: undefined }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("moves the weekly plans to another goal chosen in the modal (mode=detach&targetId)", async () => {
    const fetchMock = mockFetch(({ method, url }) => {
      if (method === "GET") return { body: goals };
      if (method === "DELETE" && url === "/api/goals/g1")
        return { status: 409, body: { error: { code: "HAS_WEEKLY_PLANS", message: "x", details: { weeklyPlanCount: 1 } } } };
      if (method === "DELETE" && url === "/api/goals/g1?mode=detach&targetId=g2") return { status: 204 };
      return undefined;
    });
    renderWithClient(<GoalsView />);
    const [first] = await screen.findAllByRole("listitem");

    await userEvent.click(within(first).getByRole("button", { name: "삭제" }));
    const dialog = await screen.findByRole("dialog", { name: "'운동' 목표 삭제" });
    await userEvent.click(within(dialog).getByRole("radio", { name: "다른 상위로 이동" }));
    const select = await within(dialog).findByLabelText("이동할 목표");
    // the goal being deleted is not offered as a target
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["대상을 선택하세요", `독서 (${year})`]);
    await userEvent.selectOptions(select, "g2");
    await userEvent.click(within(dialog).getByRole("button", { name: "이동 후 삭제" }));

    await waitFor(() =>
      expect(fetchCalls(fetchMock)).toContainEqual({
        method: "DELETE",
        url: "/api/goals/g1?mode=detach&targetId=g2",
        body: undefined,
      }),
    );
    expect(fetchCalls(fetchMock).some((c) => c.url === "/api/goals")).toBe(true);
  });
});

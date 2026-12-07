// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DashboardView } from "@/features/dashboard/components/DashboardView";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";
import type { Dashboard, DashboardWeek } from "@/types";

const year = new Date().getFullYear();

function week(overrides: Partial<DashboardWeek> & Pick<DashboardWeek, "weeklyPlanId" | "title">): DashboardWeek {
  return {
    goalId: "g1",
    goalTitle: "운동",
    startDate: `${year}-01-05`,
    endDate: `${year}-01-11`,
    progress: calculateProgress(0, 0),
    fromSnapshot: false,
    carriedOver: 0,
    ...overrides,
  };
}

const w1 = week({ weeklyPlanId: "p1", title: "1주차", progress: calculateProgress(1, 4), fromSnapshot: true, carriedOver: 2 });
const w2 = week({ weeklyPlanId: "p2", title: "2주차", startDate: `${year}-01-12`, endDate: `${year}-01-18` });
const w3 = week({
  weeklyPlanId: "p3",
  title: "3주차",
  startDate: `${year}-01-19`,
  endDate: `${year}-01-25`,
  progress: calculateProgress(1, 2),
});

const data: Dashboard = {
  year,
  goals: [
    { id: "g1", title: "운동", year, progress: calculateProgress(2, 6), series: [w1, w2, w3], carriedOver: 2 },
    { id: "g2", title: "독서", year, progress: calculateProgress(0, 0), series: [], carriedOver: 0 },
  ],
  weeks: [w1, w2, w3],
  carryOver: { total: 2 },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("DashboardView (/dashboard)", () => {
  it("shows an accessible achievement trend chart per goal (snapshot weeks marked, empty weeks not plotted as 0%)", async () => {
    const fetchMock = mockFetch(({ url }) => (url.startsWith("/api/dashboard") ? { body: data } : undefined));
    renderWithClient(<DashboardView />);

    const chart = await screen.findByRole("img", { name: /운동 주차별 달성률 추이/ });
    expect(fetchCalls(fetchMock)[0].url).toBe(`/api/dashboard?year=${year}`);
    // only weeks with a percentage get a point; the empty week breaks the line
    const points = chart.querySelectorAll("circle");
    expect(points).toHaveLength(2);
    expect(points[0]).toHaveClass("chart__point--snapshot");
    expect(points[0].querySelector("title")).toHaveTextContent("1주차");
    expect(points[0].querySelector("title")).toHaveTextContent("25% (1/4), 종료 시점 스냅샷");
    expect(chart.querySelectorAll("polyline")).toHaveLength(2);

    const table = screen.getByRole("table", { name: "운동 주차별 달성률 데이터" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      `1주차${year}-01-05 ~ ${year}-01-1125% (스냅샷)`,
      `2주차${year}-01-12 ~ ${year}-01-18할 일 없음`,
      `3주차${year}-01-19 ~ ${year}-01-2550%`,
    ]);

    expect(screen.getByRole("progressbar", { name: "운동 연간 달성률" })).toHaveAttribute("aria-valuenow", "33");
    // a goal without weekly plans gets an empty-state message instead of a chart
    expect(screen.queryByRole("img", { name: /독서/ })).not.toBeInTheDocument();
    expect(screen.getByText("주간 계획이 없어 추이를 표시할 수 없습니다.")).toBeInTheDocument();
  });

  it("compares weekly progress and shows carry-over statistics", async () => {
    mockFetch(({ url }) => (url.startsWith("/api/dashboard") ? { body: data } : undefined));
    renderWithClient(<DashboardView />);

    const weeks = await screen.findByRole("region", { name: "주간 진행률 비교" });
    const rows = within(weeks).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole("progressbar", { name: "운동 1주차 진행률" })).toHaveAttribute("aria-valuenow", "25");
    expect(within(rows[0]).getByText("(종료)")).toBeInTheDocument();
    expect(within(rows[0]).getByText("2건")).toBeInTheDocument();
    expect(within(rows[1]).getByText("할 일 없음")).toBeInTheDocument();
    expect(within(rows[2]).getByRole("progressbar", { name: "운동 3주차 진행률" })).toHaveAttribute("aria-valuenow", "50");

    const carry = screen.getByRole("region", { name: "이월 통계" });
    expect(within(carry).getByLabelText("총 이월 건수 2건")).toHaveTextContent("2건");
    expect(within(carry).getByText("운동: 2건")).toBeInTheDocument();
    expect(within(carry).getByText("독서: 0건")).toBeInTheDocument();
  });

  it("shows the empty-state message when the year has no data, and refetches for another year", async () => {
    const fetchMock = mockFetch(({ url }) =>
      url.startsWith("/api/dashboard") ? { body: { year: 2030, goals: [], weeks: [], carryOver: { total: 0 } } } : undefined,
    );
    renderWithClient(<DashboardView />);

    const input = screen.getByLabelText("연도");
    await userEvent.clear(input);
    await userEvent.type(input, "2030");
    expect(await screen.findByText("2030년에 등록된 목표가 없어 표시할 데이터가 없습니다.")).toBeInTheDocument();
    await waitFor(() => expect(fetchCalls(fetchMock).some((call) => call.url === "/api/dashboard?year=2030")).toBe(true));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows the API error message", async () => {
    mockFetch(() => ({ status: 500, body: { error: { code: "INTERNAL", message: "서버 오류가 발생했습니다." } } }));
    renderWithClient(<DashboardView />);
    expect(await screen.findByRole("alert")).toHaveTextContent("서버 오류가 발생했습니다.");
  });
});

// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WeeksView } from "@/features/weekly-plan/components/WeeksView";
import { calculateProgress } from "@/lib/progress";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const goals = [
  { id: "g1", title: "운동", year: 2026, progress: calculateProgress(0, 0), createdAt: "", updatedAt: "" },
  { id: "g2", title: "독서", year: 2026, progress: calculateProgress(0, 0), createdAt: "", updatedAt: "" },
];
const plan = {
  id: "p1",
  goalId: "g1",
  title: "1주차",
  startDate: "2026-03-02",
  endDate: "2026-03-08",
  progress: calculateProgress(0, 0),
  createdAt: "",
  updatedAt: "",
};

function routes(opts: { goals?: unknown[]; plans?: unknown[]; extra?: (method: string, url: string) => ReturnType<Parameters<typeof mockFetch>[0]> } = {}) {
  return mockFetch(({ method, url }) => {
    const custom = opts.extra?.(method, url);
    if (custom) return custom;
    if (method === "GET" && url.startsWith("/api/goals")) return { body: opts.goals ?? goals };
    if (method === "GET" && url.startsWith("/api/weekly-plans")) return { body: opts.plans ?? [plan] };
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

describe("WeeksView (/weeks) weekly plan CRUD", () => {
  it("creates a weekly plan under the chosen goal straight from /weeks", async () => {
    const fetchSpy = routes({
      plans: [],
      extra: (method, url) =>
        method === "POST" && url === "/api/weekly-plans" ? { status: 201, body: { ...plan, id: "p9" } } : undefined,
    });
    renderWithClient(<WeeksView />);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText("상위 1년 목표"), "g2");
    await user.type(screen.getByLabelText("주간 계획 제목"), "새 주");
    await user.click(screen.getByRole("button", { name: "주간 계획 추가" }));

    await waitFor(() => expect(fetchCalls(fetchSpy).some((c) => c.method === "POST")).toBe(true));
    const post = fetchCalls(fetchSpy).find((c) => c.method === "POST")!;
    expect(post.url).toBe("/api/weekly-plans");
    expect(post.body).toMatchObject({ goalId: "g2", title: "새 주" });
  });

  it("defaults the goal to the first one when the user does not choose", async () => {
    const fetchSpy = routes({
      plans: [],
      extra: (method, url) =>
        method === "POST" && url === "/api/weekly-plans" ? { status: 201, body: { ...plan, id: "p9" } } : undefined,
    });
    renderWithClient(<WeeksView />);
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("주간 계획 제목"), "기본 목표");
    await user.click(screen.getByRole("button", { name: "주간 계획 추가" }));

    await waitFor(() => expect(fetchCalls(fetchSpy).some((c) => c.method === "POST")).toBe(true));
    expect(fetchCalls(fetchSpy).find((c) => c.method === "POST")!.body).toMatchObject({ goalId: "g1" });
  });

  it("explains that a goal is needed first when there are no goals", async () => {
    routes({ goals: [], plans: [] });
    renderWithClient(<WeeksView />);

    expect(await screen.findByText(/주간 계획은 1년 목표에 속합니다/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "연간 목표" })).toHaveAttribute("href", "/goals");
    expect(screen.queryByRole("button", { name: "주간 계획 추가" })).not.toBeInTheDocument();
  });

  it("edits a weekly plan from the list", async () => {
    const fetchSpy = routes({
      extra: (method, url) =>
        method === "PATCH" && url === "/api/weekly-plans/p1" ? { body: { ...plan, title: "바뀐 주" } } : undefined,
    });
    renderWithClient(<WeeksView />);
    const user = userEvent.setup();

    const item = (await screen.findAllByRole("listitem"))[0];
    await user.click(within(item).getByRole("button", { name: "수정" }));
    const dialog = await screen.findByRole("dialog");
    const title = within(dialog).getByLabelText("주간 계획 제목");
    await user.clear(title);
    await user.type(title, "바뀐 주");
    await user.click(within(dialog).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(fetchCalls(fetchSpy).some((c) => c.method === "PATCH")).toBe(true));
    expect(fetchCalls(fetchSpy).find((c) => c.method === "PATCH")!.body).toMatchObject({ title: "바뀐 주" });
  });

  it("deletes a weekly plan from the list", async () => {
    const fetchSpy = routes({
      extra: (method, url) => (method === "DELETE" && url === "/api/weekly-plans/p1" ? { status: 204 } : undefined),
    });
    renderWithClient(<WeeksView />);
    const user = userEvent.setup();

    const item = (await screen.findAllByRole("listitem"))[0];
    await user.click(within(item).getByRole("button", { name: "삭제" }));

    await waitFor(() => expect(fetchCalls(fetchSpy).some((c) => c.method === "DELETE")).toBe(true));
    expect(fetchCalls(fetchSpy).find((c) => c.method === "DELETE")!.url).toBe("/api/weekly-plans/p1");
  });
});

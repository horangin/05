// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoalsView } from "@/features/goal/components/GoalsView";
import { TodayView } from "@/features/task/components/TodayView";
import { WeeksView } from "@/features/weekly-plan/components/WeeksView";
import { mockFetch, renderWithClient } from "@/test/render";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Every list screen (goals, weeks, today) must render loading, error and empty states. */
const screens: { name: string; ui: () => ReactElement; listUrl: string; emptyText: RegExp }[] = [
  { name: "goals (/goals)", ui: () => <GoalsView />, listUrl: "/api/goals", emptyText: /등록된 목표가 없습니다/ },
  {
    name: "weeks (/weeks)",
    ui: () => <WeeksView />,
    listUrl: "/api/weekly-plans",
    emptyText: /등록된 주간 계획이 없습니다/,
  },
  {
    name: "today (/today)",
    ui: () => <TodayView initialDate="2026-03-03" />,
    listUrl: "/api/tasks",
    emptyText: /2026-03-03 마감인 할 일이 없습니다/,
  },
];

describe.each(screens)("$name list states", ({ ui, listUrl, emptyText }) => {
  it("shows a loading status while the list request is pending", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    renderWithClient(ui());
    // the weeks screen has a second loader for its create form's goal list
    const statuses = await screen.findAllByRole("status");
    for (const status of statuses) expect(status).toHaveTextContent("불러오는 중…");
    expect(screen.queryByText(emptyText)).not.toBeInTheDocument();
  });

  it("shows the API error message when the list request fails", async () => {
    mockFetch(({ method, url }) => {
      if (method === "GET" && url.startsWith(listUrl))
        return { status: 500, body: { error: { code: "INTERNAL", message: "목록을 불러오지 못했습니다." } } };
      // the weeks screen also loads the goal list for its create form
      // the today screen's create form loads the weekly plan list for its plan link
      if (method === "GET" && url.startsWith("/api/weekly-plans")) return { body: [] };
      return method === "GET" && url.startsWith("/api/goals") ? { body: [{ id: "g1", title: "목표", year: 2026 }] } : undefined;
    });
    renderWithClient(ui());
    expect(await screen.findByRole("alert")).toHaveTextContent("목록을 불러오지 못했습니다.");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(emptyText)).not.toBeInTheDocument();
  });

  it("shows a network error message when the server is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    renderWithClient(ui());
    // every request fails, so each loader on the screen (list + create-form data) reports it
    const alerts = await screen.findAllByRole("alert");
    for (const alert of alerts) expect(alert).toHaveTextContent("서버에 연결할 수 없습니다.");
  });

  it("shows the empty state when the list is empty", async () => {
    mockFetch(({ method, url }) => {
      if (method === "GET" && url.startsWith(listUrl)) return { body: [] };
      // the today screen's create form loads the weekly plan list for its plan link
      if (method === "GET" && url.startsWith("/api/weekly-plans")) return { body: [] };
      return method === "GET" && url.startsWith("/api/goals") ? { body: [{ id: "g1", title: "목표", year: 2026 }] } : undefined;
    });
    renderWithClient(ui());
    expect(await screen.findByText(emptyText)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

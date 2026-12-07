// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Nav } from "@/components/Nav";
import { navigation } from "@/lib/navigation";
import { queryKeys } from "@/lib/queryKeys";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const pathname = vi.hoisted(() => ({ value: "/goals" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

const USER = { id: "u1", username: "octocat", avatarUrl: "https://avatars.example/octocat.png" };

function mockMe(user: typeof USER | null) {
  return mockFetch(({ url }) => {
    if (url === "/api/auth/me") {
      return user ? { body: user } : { status: 401, body: { error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." } } };
    }
    return undefined;
  });
}

beforeEach(() => {
  mockMe(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Nav", () => {
  it("links to the 할 일, 주간 계획 and 1년 목표 views", () => {
    renderWithClient(<Nav />);
    expect(screen.getByRole("link", { name: "1년 목표" })).toHaveAttribute("href", "/goals");
    expect(screen.getByRole("link", { name: "주간 계획" })).toHaveAttribute("href", "/weeks");
    expect(screen.getByRole("link", { name: "할 일" })).toHaveAttribute("href", "/today");
  });

  it("marks the weekly link active on /weeks/[weekId]", () => {
    pathname.value = "/weeks/abc";
    renderWithClient(<Nav />);
    expect(screen.getByRole("link", { name: "주간 계획" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "1년 목표" })).not.toHaveAttribute("aria-current");
  });

  it("links to the dashboard and marks it active on /dashboard", () => {
    pathname.value = "/dashboard";
    renderWithClient(<Nav />);
    expect(screen.getByRole("link", { name: "대시보드" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "대시보드" })).toHaveAttribute("aria-current", "page");
  });
});

describe("Nav — signed-in user", () => {
  beforeEach(() => {
    pathname.value = "/goals";
  });

  it("shows the GitHub username and avatar of the logged-in user", async () => {
    mockMe(USER);
    renderWithClient(<Nav />);
    const avatar = await screen.findByRole("img", { name: "octocat" });
    expect(avatar).toHaveAttribute("src", USER.avatarUrl);
    expect(avatar).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(screen.getByText("octocat")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });

  it("shows no user section or logout button when /api/auth/me is 401", async () => {
    const fetchMock = mockMe(null);
    renderWithClient(<Nav />);
    await waitFor(() => expect(fetchCalls(fetchMock).some((call) => call.url === "/api/auth/me")).toBe(true));
    expect(screen.queryByRole("button", { name: "로그아웃" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("logs out with POST /auth/logout, clears the query cache and goes to /login", async () => {
    const assign = vi.spyOn(navigation, "assign").mockImplementation(() => {});
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/auth/me") return Response.json(USER);
      if (url === "/auth/logout") return new Response(null, { status: 303, headers: { Location: "/" } });
      throw new Error(`unexpected ${init?.method ?? "GET"} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const { client } = renderWithClient(<Nav />);
    client.setQueryData(queryKeys.goalList(), [{ id: "previous-user-goal" }]);

    await userEvent.click(await screen.findByRole("button", { name: "로그아웃" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("/login"));
    expect(assign).toHaveBeenCalledTimes(1);
    const logoutCall = fetchMock.mock.calls.find(([input]) => String(input) === "/auth/logout");
    expect(logoutCall?.[1]).toMatchObject({ method: "POST", redirect: "manual" });
    expect(client.getQueryData(queryKeys.goalList())).toBeUndefined();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("stays on the page and shows an error when the logout request fails", async () => {
    const assign = vi.spyOn(navigation, "assign").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input) === "/api/auth/me") return Response.json(USER);
        return Response.json({ error: { code: "LOGOUT_FAILED", message: "x" } }, { status: 500 });
      }),
    );
    const { client } = renderWithClient(<Nav />);
    await userEvent.click(await screen.findByRole("button", { name: "로그아웃" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다");
    expect(assign).not.toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.currentUser)).toEqual(USER);
  });
});

describe("Nav — /login", () => {
  it("shows only the brand (no menu links, no user section, no /api/auth/me request)", () => {
    pathname.value = "/login";
    const fetchMock = mockMe(USER);
    renderWithClient(<Nav />);
    expect(screen.getByRole("link", { name: "목표 플래너" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("navigation", { name: "주요 메뉴" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "1년 목표" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "로그아웃" })).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { LoginView, loginErrorMessage } from "@/features/auth/components/LoginView";
import LoginPage from "@/app/login/page";
import { navigation } from "@/lib/navigation";
import { fetchCalls, mockFetch, renderWithClient } from "@/test/render";

const USER = { id: "u1", username: "octocat", avatarUrl: "https://avatars.example/octocat.png" };

function mockMe(user: typeof USER | null) {
  return mockFetch(({ url }) => {
    if (url !== "/api/auth/me") return undefined;
    return user ? { body: user } : { status: 401, body: { error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." } } };
  });
}

let assign: MockInstance<(url: string) => void>;
beforeEach(() => {
  assign = vi.spyOn(navigation, "assign").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function loginButton() {
  return screen.getByRole("link", { name: "GitHub 로 로그인" });
}

describe("LoginView", () => {
  it("links the 'GitHub 로 로그인' button to /auth/github", () => {
    mockMe(null);
    renderWithClient(<LoginView />);
    expect(loginButton()).toHaveAttribute("href", "/auth/github");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("passes ?next through to /auth/github", () => {
    mockMe(null);
    renderWithClient(<LoginView next="/goals?year=2026" />);
    const href = new URL(loginButton().getAttribute("href") ?? "", "http://localhost");
    expect(href.pathname).toBe("/auth/github");
    expect(href.searchParams.get("next")).toBe("/goals?year=2026");
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)"])(
    "drops an unsafe next value (%s) with the same safeNext rule as /auth/github",
    (next) => {
      mockMe(null);
      renderWithClient(<LoginView next={next} />);
      expect(loginButton()).toHaveAttribute("href", "/auth/github");
    },
  );

  it.each([
    ["oauth_not_configured", /로그인 설정이 아직 되어 있지 않습니다.*docs\/GITHUB_OAUTH\.md/],
    ["invalid_state", /만료되었거나 유효하지 않습니다/],
    ["oauth_denied", /취소되었거나 거부되었습니다/],
    ["missing_code", /인가 코드를 받지 못했습니다/],
    ["token_exchange_failed", /GitHub 인증에 실패했습니다/],
    ["user_fetch_failed", /GitHub 인증에 실패했습니다/],
    ["login_failed", /로그인 처리 중 오류가 발생했습니다/],
  ])("shows a readable message for ?error=%s", (code, message) => {
    mockMe(null);
    renderWithClient(<LoginView error={code} />);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
  });

  it.each(["something_new", "constructor", "__proto__", "<img src=x onerror=alert(1)>", "<b>해킹</b> 메시지"])(
    "shows only the generic message for an unknown code and never echoes it (%s)",
    (code) => {
      mockMe(null);
      const { container } = renderWithClient(<LoginView error={code} />);
      expect(screen.getByRole("alert")).toHaveTextContent("로그인 중 알 수 없는 오류가 발생했습니다");
      expect(container.textContent).not.toContain(code);
      expect(container.innerHTML).not.toContain(code);
      expect(container.querySelector("b, img")).toBeNull();
    },
  );

  it("maps only own keys (no prototype lookups)", () => {
    expect(loginErrorMessage("toString")).toBe(loginErrorMessage("unknown"));
    expect(loginErrorMessage(null)).toBeNull();
    expect(loginErrorMessage("")).toBeNull();
  });

  it("sends an already logged-in user to next", async () => {
    mockMe(USER);
    renderWithClient(<LoginView next="/weeks/abc" />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/weeks/abc"));
  });

  it("sends an already logged-in user to / when next is missing or unsafe", async () => {
    mockMe(USER);
    renderWithClient(<LoginView next="//evil.com" />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  });

  it("stays on /login when /api/auth/me is 401 (no redirect loop)", async () => {
    const fetchMock = mockMe(null);
    renderWithClient(<LoginView next="/goals" />);
    await waitFor(() => expect(fetchCalls(fetchMock).map((call) => call.url)).toContain("/api/auth/me"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(assign).not.toHaveBeenCalled();
    expect(loginButton()).toBeInTheDocument();
  });
});

describe("/login page", () => {
  it("reads next and error from the query", async () => {
    mockMe(null);
    renderWithClient(await LoginPage({ searchParams: Promise.resolve({ next: "/today", error: "oauth_denied" }) }));
    expect(new URL(loginButton().getAttribute("href") ?? "", "http://localhost").searchParams.get("next")).toBe("/today");
    expect(screen.getByRole("alert")).toHaveTextContent(/거부되었습니다/);
  });

  it("uses the first value of repeated query keys", async () => {
    mockMe(null);
    renderWithClient(await LoginPage({ searchParams: Promise.resolve({ next: ["/goals", "//evil.com"], error: ["missing_code", "x"] }) }));
    expect(new URL(loginButton().getAttribute("href") ?? "", "http://localhost").searchParams.get("next")).toBe("/goals");
    expect(screen.getByRole("alert")).toHaveTextContent(/인가 코드/);
  });
});

import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { buildLoginRedirect, PROTECTED_PAGE_PREFIXES, shouldRedirectToLogin } from "@/lib/auth/loginRedirect";
import { config, proxy } from "@/proxy";

const APP = "http://localhost:3000";

describe("shouldRedirectToLogin", () => {
  it.each([
    ["/", true],
    ["/goals", true],
    ["/goals/abc", true],
    ["/weeks", true],
    ["/weeks/abc", true],
    ["/today", true],
    ["/dashboard", true],
    ["/dashboard/x/y", true],
    ["/login", false],
    ["/auth/github", false],
    ["/auth/github/callback", false],
    ["/auth/logout", false],
    ["/api/goals", false],
    ["/api/auth/me", false],
    ["/_next/static/chunks/app.js", false],
    ["/_next/image", false],
    ["/favicon.ico", false],
    ["/goalsx", false],
    ["//evil.com", false],
    ["//goals", false],
  ])("without a session cookie %s -> redirect=%s", (pathname, expected) => {
    expect(shouldRedirectToLogin(pathname, false)).toBe(expected);
  });

  it.each(["/", "/goals", "/weeks/abc", "/today", "/dashboard"])("never redirects %s when the cookie is present", (pathname) => {
    expect(shouldRedirectToLogin(pathname, true)).toBe(false);
  });
});

describe("buildLoginRedirect", () => {
  it("encodes the original path and query into next", () => {
    expect(buildLoginRedirect("/goals", "?year=2026&x=a b")).toBe(
      `/login?next=${encodeURIComponent("/goals?year=2026&x=a b")}`,
    );
    const url = new URL(buildLoginRedirect("/weeks/abc", "?q=%26%3D"), APP);
    expect(url.pathname).toBe("/login");
    expect(url.searchParams.get("next")).toBe("/weeks/abc?q=%26%3D");
  });

  it("omits next for the home page", () => {
    expect(buildLoginRedirect("/", "")).toBe("/login");
  });

  it.each(["//evil.com", "//evil.com/goals", "/\\evil.com"])(
    "never produces an off-site next for an abnormal pathname (%s)",
    (pathname) => {
      const target = buildLoginRedirect(pathname, "?a=1");
      expect(target).toBe("/login");
      expect(new URL(target, APP).origin).toBe(APP);
    },
  );
});

describe("proxy()", () => {
  function run(path: string, cookie?: string) {
    return proxy(new NextRequest(`${APP}${path}`, { headers: cookie ? { cookie } : {} }));
  }

  it.each(["/", "/goals", "/weeks/abc", "/today?date=2026-03-03", "/dashboard"])(
    "redirects a logged-out request for %s to /login with next",
    (path) => {
      const response = run(path);
      expect(response.status).toBe(307);
      const location = new URL(response.headers.get("location") ?? "");
      expect(location.origin).toBe(APP);
      expect(location.pathname).toBe("/login");
      expect(location.searchParams.get("next") ?? "/").toBe(path);
    },
  );

  it("lets the request through when the session cookie exists", () => {
    const response = run("/goals", "gp_session=some-token");
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("location")).toBeNull();
  });

  it("is only an optimistic check: a forged cookie passes, the API 401 is the real authorization", () => {
    // Validity is NOT checked here; data APIs reject this cookie with 401 UNAUTHORIZED
    // (src/app/api/__tests__/auth-required.test.ts) and the client then navigates to /login (src/lib/http.ts).
    const response = run("/dashboard", "gp_session=forged");
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("ignores other cookies (only gp_session counts)", () => {
    expect(run("/goals", "gp_oauth_state=abc.%2F").status).toBe(307);
  });

  it.each(["/login", "/login?next=%2Fgoals", "/auth/github", "/api/goals"])("does not redirect excluded path %s", (path) => {
    const response = run(path);
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("proxy config.matcher", () => {
  it("covers exactly the home page and every protected prefix (with sub-paths)", () => {
    expect(config.matcher).toEqual(["/", ...PROTECTED_PAGE_PREFIXES.map((prefix) => `${prefix}/:path*`)]);
  });

  it("does not include /login, /auth, /api or /_next", () => {
    for (const source of config.matcher) {
      expect(source).not.toMatch(/^\/(login|auth|api|_next)/);
    }
  });
});

// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { authApi } from "@/features/auth/api";
import { ApiClientError, request } from "@/lib/http";
import { navigation, resetLoginRedirect } from "@/lib/navigation";
import { mockFetch } from "@/test/render";

const UNAUTHORIZED = { status: 401, body: { error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." } } };

let assign: MockInstance<(url: string) => void>;
beforeEach(() => {
  resetLoginRedirect();
  window.history.replaceState(null, "", "/goals?year=2026");
  assign = vi.spyOn(navigation, "assign").mockImplementation(() => {});
});
afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Resolves to "pending" when the promise has not settled after a few ticks. */
async function settle(promise: Promise<unknown>): Promise<unknown> {
  const pending = new Promise((resolve) => setTimeout(() => resolve("pending"), 20));
  return Promise.race([promise.then(() => "resolved", (error: unknown) => error), pending]);
}

describe("request() — 401 UNAUTHORIZED", () => {
  it("navigates to /login?next=<current path> instead of surfacing an error", async () => {
    mockFetch(() => UNAUTHORIZED);
    expect(await settle(request("/api/goals"))).toBe("pending");
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(`/login?next=${encodeURIComponent("/goals?year=2026")}`);
  });

  it("navigates only once when several requests fail together", async () => {
    mockFetch(() => UNAUTHORIZED);
    const results = await Promise.all([
      settle(request("/api/goals")),
      settle(request("/api/weekly-plans")),
      settle(request("/api/tasks", { method: "POST", body: { title: "x" } })),
    ]);
    expect(results).toEqual(["pending", "pending", "pending"]);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it("does not navigate on /login (no redirect loop) and throws the API error instead", async () => {
    window.history.replaceState(null, "", "/login?next=%2Fgoals");
    mockFetch(() => UNAUTHORIZED);
    const error = await settle(request("/api/goals"));
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).status).toBe(401);
    expect(assign).not.toHaveBeenCalled();
  });

  it("does not navigate when redirectOnUnauthorized is false", async () => {
    mockFetch(() => UNAUTHORIZED);
    const error = await settle(request("/api/auth/me", { redirectOnUnauthorized: false }));
    expect(error).toBeInstanceOf(ApiClientError);
    expect(assign).not.toHaveBeenCalled();
  });

  it("treats /api/auth/me 401 as 'logged out' (null) without navigating", async () => {
    mockFetch(({ url }) => (url === "/api/auth/me" ? UNAUTHORIZED : undefined));
    expect(await authApi.me()).toBeNull();
    expect(assign).not.toHaveBeenCalled();
  });

  it("does not navigate for a 401 with another code or for other statuses", async () => {
    mockFetch(({ url }) =>
      url === "/api/a"
        ? { status: 401, body: { error: { code: "SOMETHING_ELSE", message: "x" } } }
        : { status: 403, body: { error: { code: "UNAUTHORIZED", message: "x" } } },
    );
    expect(await settle(request("/api/a"))).toBeInstanceOf(ApiClientError);
    expect(await settle(request("/api/b"))).toBeInstanceOf(ApiClientError);
    expect(assign).not.toHaveBeenCalled();
  });
});

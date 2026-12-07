import { expect, test as base, type Page } from "@playwright/test";

/** Mock GitHub started by e2e/server.mjs (port shared through playwright.config.ts). */
export const MOCK_GITHUB_URL = `http://127.0.0.1:${process.env.E2E_MOCK_GITHUB_PORT ?? "3101"}`;

export interface MockGithubUser {
  login: string;
  id: number;
}

export const ALICE: MockGithubUser = { login: "alice", id: 1001 };
export const BOB: MockGithubUser = { login: "bob", id: 1002 };

/**
 * Playwright `test` whose browser context fails the test if it ever requests anything outside 127.0.0.1
 * (e.g. github.com or avatars.githubusercontent.com). Only the app and the mock GitHub are allowed.
 */
export const test = base.extend({
  context: async ({ context }, provide) => {
    const external: string[] = [];
    context.on("request", (request) => {
      const url = new URL(request.url());
      if ((url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "127.0.0.1") {
        external.push(request.url());
      }
    });
    await provide(context);
    expect(external, "browser requests outside 127.0.0.1").toEqual([]);
  },
});

/** Unique suffix so tests sharing the one in-memory DB never collide on titles. */
export function unique(label: string): string {
  return `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Tells the mock GitHub which account the next /login/oauth/authorize call signs in. */
export async function setNextGithubUser(user: MockGithubUser): Promise<void> {
  const res = await fetch(`${MOCK_GITHUB_URL}/__test__/next-user`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(user),
  });
  expect(res.status).toBe(200);
}

/** Clears the queued account, so the next authorize call stops at the mock with 400 instead of redirecting back. */
export async function clearNextGithubUser(): Promise<void> {
  const res = await fetch(`${MOCK_GITHUB_URL}/__test__/next-user`, { method: "DELETE" });
  expect(res.status).toBe(200);
}

/**
 * Real login through the UI: /login → 'GitHub 로 로그인' → mock authorize → /auth/github/callback → `next`.
 * Resolves once the app shows the signed-in user in the header.
 */
export async function loginAs(page: Page, user: MockGithubUser, next = "/goals"): Promise<void> {
  await setNextGithubUser(user);
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("link", { name: "GitHub 로 로그인" }).click();
  await page.waitForURL((url) => `${url.pathname}${url.search}` === next);
  await expect(page.locator(".nav__user").getByText(user.login, { exact: true })).toBeVisible();
}

/** Logs out with the header button and waits for the login screen. */
export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.waitForURL((url) => url.pathname === "/login");
}

import { expect, type APIRequestContext } from "@playwright/test";
import { ALICE, BOB, clearNextGithubUser, loginAs, logout, MOCK_GITHUB_URL, setNextGithubUser, test, unique } from "./helpers";

const SESSION_COOKIE = "gp_session";

async function createGoalViaApi(request: APIRequestContext, title: string): Promise<string> {
  const res = await request.post("/api/goals", { data: { title, year: new Date().getFullYear() } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function goalIds(request: APIRequestContext): Promise<string[]> {
  const res = await request.get("/api/goals");
  expect(res.status()).toBe(200);
  return ((await res.json()) as { id: string }[]).map((goal) => goal.id);
}

test("logged out /goals → /login → GitHub(mock) → /goals with user, create goal, logout ends the session", async ({
  page,
  request,
}) => {
  // (a) Logged out: the protected page sends the user to the login screen and remembers where they were going.
  await page.goto("/goals");
  await page.waitForURL((url) => url.pathname === "/login");
  expect(new URL(page.url()).search).toBe("?next=%2Fgoals");

  // (b) 'GitHub 로 로그인' goes through the mock authorize endpoint and the callback, then honours next=/goals.
  await setNextGithubUser(ALICE);
  const authorize = page.waitForRequest((req) => req.url().startsWith(`${MOCK_GITHUB_URL}/login/oauth/authorize?`));
  const callback = page.waitForRequest((req) => new URL(req.url()).pathname === "/auth/github/callback");
  await page.getByRole("link", { name: "GitHub 로 로그인" }).click();
  const authorizeUrl = new URL((await authorize).url());
  expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(new URL("/auth/github/callback", page.url()).toString());
  const callbackUrl = new URL((await callback).url());
  expect(callbackUrl.searchParams.get("state")).toBe(authorizeUrl.searchParams.get("state"));
  await page.waitForURL((url) => url.pathname === "/goals");
  expect(new URL(page.url()).search).toBe("");

  const userMenu = page.locator(".nav__user");
  await expect(userMenu.getByText(ALICE.login, { exact: true })).toBeVisible();
  const avatar = userMenu.getByRole("img", { name: ALICE.login });
  await expect(avatar).toHaveAttribute("src", `${MOCK_GITHUB_URL}/avatars/${ALICE.login}.svg`);
  await expect.poll(() => avatar.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // (c) Create a goal as the logged-in user.
  const goalTitle = unique("로그인 목표");
  await page.getByLabel("목표 제목").fill(goalTitle);
  await page.getByRole("button", { name: "목표 추가" }).click();
  await expect(page.getByRole("link", { name: goalTitle })).toBeVisible();

  const session = (await page.context().cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
  expect(session?.value).toBeTruthy();
  const oldCookie = { cookie: `${SESSION_COOKIE}=${session!.value}` };
  // The saved cookie is a working session before logout.
  const before = await request.get("/api/goals", { headers: oldCookie });
  expect(before.status()).toBe(200);
  expect(((await before.json()) as { title: string }[]).map((goal) => goal.title)).toContain(goalTitle);

  // (d) Logout → login screen; the protected page redirects again; the old session cookie no longer works.
  await logout(page);
  expect((await page.context().cookies()).some((cookie) => cookie.name === SESSION_COOKIE)).toBe(false);
  await page.goto("/goals");
  await page.waitForURL((url) => url.pathname === "/login");
  expect(new URL(page.url()).search).toBe("?next=%2Fgoals");
  await expect(page.getByRole("link", { name: "GitHub 로 로그인" })).toBeVisible();

  const after = await request.get("/api/goals", { headers: oldCookie });
  expect(after.status()).toBe(401);
  expect(((await after.json()) as { error: { code: string } }).error.code).toBe("UNAUTHORIZED");
  expect((await request.get("/api/auth/me", { headers: oldCookie })).status()).toBe(401);
});

test("a second user sees none of the first user's goals and gets 404 for their ids, and vice versa", async ({ page }) => {
  const api = page.request; // shares the browser's session cookie

  // alice creates a goal.
  await loginAs(page, ALICE);
  const aliceTitle = unique("alice 목표");
  const aliceGoalId = await createGoalViaApi(api, aliceTitle);
  await page.reload();
  await expect(page.getByRole("link", { name: aliceTitle })).toBeVisible();
  const aliceIds = await goalIds(api);
  expect(aliceIds).toContain(aliceGoalId);
  await logout(page);

  // bob logs in: his list (loaded, with his own new goal in it) has none of alice's goals.
  await loginAs(page, BOB);
  const bobTitle = unique("bob 목표");
  await page.getByLabel("목표 제목").fill(bobTitle);
  await page.getByRole("button", { name: "목표 추가" }).click();
  await expect(page.getByRole("link", { name: bobTitle })).toBeVisible();
  await expect(page.getByRole("link", { name: aliceTitle })).toHaveCount(0);
  const bobIds = await goalIds(api);
  expect(bobIds.filter((id) => aliceIds.includes(id))).toEqual([]);
  const bobGoalId = bobIds.find((id) => !aliceIds.includes(id));
  expect(bobGoalId).toBeTruthy();

  // Direct access to alice's goal id is a 404 (not 403: its existence is not revealed), also for writes.
  const read = await api.get(`/api/goals/${aliceGoalId}`);
  expect(read.status()).toBe(404);
  expect(((await read.json()) as { error: { code: string } }).error.code).toBe("NOT_FOUND");
  expect((await api.patch(`/api/goals/${aliceGoalId}`, { data: { title: "bob 이 바꿈" } })).status()).toBe(404);
  expect((await api.delete(`/api/goals/${aliceGoalId}`)).status()).toBe(404);
  await logout(page);

  // alice again: her goal is intact and bob's data is invisible to her.
  await loginAs(page, ALICE);
  await expect(page.getByRole("link", { name: aliceTitle })).toBeVisible();
  await expect(page.getByRole("link", { name: bobTitle })).toHaveCount(0);
  const aliceIdsAgain = await goalIds(api);
  expect(aliceIdsAgain).toContain(aliceGoalId);
  expect(aliceIdsAgain).not.toContain(bobGoalId);
  expect((await api.get(`/api/goals/${aliceGoalId}`)).status()).toBe(200);
  expect((await api.get(`/api/goals/${bobGoalId}`)).status()).toBe(404);
});

test("a callback with a tampered state is rejected and does not log in", async ({ page }) => {
  // Start a genuine login so the browser holds a real state cookie, but stop at the mock authorize page
  // (no account queued → the mock answers 400 instead of redirecting back to the app).
  await clearNextGithubUser();
  await page.goto("/login?next=%2Fgoals");
  await page.getByRole("link", { name: "GitHub 로 로그인" }).click();
  await page.waitForURL((url) => url.href.startsWith(`${MOCK_GITHUB_URL}/login/oauth/authorize?`));
  const authorizeUrl = page.url();
  expect((await page.context().cookies()).some((cookie) => cookie.name === "gp_oauth_state")).toBe(true);

  // Get a valid one-time code from the mock for this login, then call the callback with a different state.
  await setNextGithubUser(ALICE);
  const issued = await fetch(authorizeUrl, { redirect: "manual" });
  expect(issued.status).toBe(302);
  const code = new URL(issued.headers.get("location") ?? "").searchParams.get("code");
  expect(code).toBeTruthy();
  const realState = new URL(authorizeUrl).searchParams.get("state");
  const forgedState = "forged-state-value";
  expect(forgedState).not.toBe(realState);

  await page.goto(`/auth/github/callback?code=${code}&state=${forgedState}`);
  await page.waitForURL((url) => url.pathname === "/login");
  expect(new URL(page.url()).search).toBe("?error=invalid_state");
  // (Next's route announcer is also role=alert, so match the login error by its text.)
  await expect(
    page.getByRole("alert").filter({ hasText: "로그인 요청이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요." }),
  ).toBeVisible();

  // Not logged in: no session cookie, /api/auth/me is 401, the protected page still redirects to /login.
  const cookies = await page.context().cookies();
  expect(cookies.some((cookie) => cookie.name === SESSION_COOKIE)).toBe(false);
  expect(cookies.some((cookie) => cookie.name === "gp_oauth_state")).toBe(false);
  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  await page.goto("/goals");
  await page.waitForURL((url) => url.pathname === "/login");
  expect(new URL(page.url()).search).toBe("?next=%2Fgoals");
});

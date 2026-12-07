import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as meGET } from "@/app/api/auth/me/route";
import { GET as callbackGET } from "@/app/auth/github/callback/route";
import { GET as authorizeGET } from "@/app/auth/github/route";
import { POST as logoutPOST } from "@/app/auth/logout/route";
import { hashToken } from "@/lib/auth/session";
import { SessionModel } from "@/models/Session";
import { UserModel } from "@/models/User";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";

// Obvious dummies: no real credentials are used anywhere in tests.
const CLIENT_ID = "test-client-id";
const CLIENT_SECRET = "test-client-secret";
const ACCESS_TOKEN = "test-access-token";
const APP = "http://localhost:3000";

beforeAll(async () => {
  await startTestMongo();
  await SessionModel.syncIndexes();
  await UserModel.syncIndexes();
});
afterEach(clearTestMongo);
afterAll(stopTestMongo);

beforeEach(() => {
  vi.stubEnv("GITHUB_CLIENT_ID", CLIENT_ID);
  vi.stubEnv("GITHUB_CLIENT_SECRET", CLIENT_SECRET);
  vi.stubEnv("APP_BASE_URL", APP);
  vi.stubEnv("GITHUB_OAUTH_BASE_URL", "");
  vi.stubEnv("GITHUB_API_BASE_URL", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Parses all Set-Cookie headers into name -> raw cookie string. */
function setCookies(response: Response): Map<string, string> {
  const map = new Map<string, string>();
  for (const cookie of response.headers.getSetCookie()) map.set(cookie.split("=")[0], cookie);
  return map;
}

function cookieValue(raw: string): string {
  return decodeURIComponent(raw.split(";")[0].split("=").slice(1).join("="));
}

async function startLogin(next?: string): Promise<{ state: string; cookie: string }> {
  const query = next === undefined ? "" : `?next=${encodeURIComponent(next)}`;
  const response = await authorizeGET(new Request(`${APP}/auth/github${query}`));
  const raw = setCookies(response).get("gp_oauth_state");
  if (!raw) throw new Error("state cookie missing");
  const state = new URL(response.headers.get("location") ?? "").searchParams.get("state") ?? "";
  return { state, cookie: `gp_oauth_state=${raw.split(";")[0].split("=").slice(1).join("=")}` };
}

interface GithubMockOptions {
  token?: Response | "throw";
  user?: Response | "throw";
  githubUser?: { id: number; login: string; avatar_url: string };
}

function mockGithub(options: GithubMockOptions = {}) {
  const githubUser = options.githubUser ?? { id: 4242, login: "octocat", avatar_url: "https://avatars.example/octocat.png" };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://github.com/login/oauth/access_token") {
      if (options.token === "throw") throw new TypeError("network down");
      return options.token ?? Response.json({ access_token: ACCESS_TOKEN, token_type: "bearer", scope: "read:user" });
    }
    if (url === "https://api.github.com/user") {
      if (options.user === "throw") throw new TypeError("network down");
      return options.user ?? Response.json(githubUser);
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function callback(query: Record<string, string>, cookie?: string): Promise<Response> {
  const url = new URL(`${APP}/auth/github/callback`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return callbackGET(new Request(url, { headers: cookie ? { cookie } : {} }));
}

async function login(next?: string, githubUser?: GithubMockOptions["githubUser"]) {
  const { state, cookie } = await startLogin(next);
  mockGithub({ githubUser });
  const response = await callback({ code: "test-code", state }, cookie);
  const sessionRaw = setCookies(response).get("gp_session");
  return { response, token: sessionRaw ? cookieValue(sessionRaw) : "" };
}

function expectStateCookieCleared(response: Response) {
  const raw = setCookies(response).get("gp_oauth_state");
  expect(raw).toBeDefined();
  expect(raw).toMatch(/Max-Age=0/);
}

async function expectNoSessionCreated(response: Response) {
  expect(await SessionModel.countDocuments()).toBe(0);
  expect(setCookies(response).has("gp_session")).toBe(false);
}

describe("GET /auth/github", () => {
  it("redirects to the GitHub authorize URL with client_id, redirect_uri, state and scope, and sets an httpOnly state cookie", async () => {
    const response = await authorizeGET(new Request(`${APP}/auth/github`));
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(location.searchParams.get("redirect_uri")).toBe(`${APP}/auth/github/callback`);
    expect(location.searchParams.get("scope")).toBe("read:user");
    const state = location.searchParams.get("state") ?? "";
    expect(state.length).toBeGreaterThanOrEqual(32);
    expect(location.toString()).not.toContain(CLIENT_SECRET);

    const raw = setCookies(response).get("gp_oauth_state") ?? "";
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Lax/);
    expect(raw).toMatch(/Path=\//);
    expect(raw).toMatch(/Max-Age=600/);
    expect(cookieValue(raw).startsWith(`${state}.`)).toBe(true);
  });

  it("uses a fresh random state per request", async () => {
    const a = await startLogin();
    const b = await startLogin();
    expect(a.state).not.toBe(b.state);
  });

  it("derives redirect_uri from the request origin when APP_BASE_URL is unset and honours GITHUB_OAUTH_BASE_URL", async () => {
    vi.stubEnv("APP_BASE_URL", "");
    vi.stubEnv("GITHUB_OAUTH_BASE_URL", "http://127.0.0.1:4010/");
    const response = await authorizeGET(new Request("http://example.test:8080/auth/github"));
    const location = new URL(response.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe("http://127.0.0.1:4010/login/oauth/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe("http://example.test:8080/auth/github/callback");
  });

  it.each([
    ["GITHUB_CLIENT_ID", ""],
    ["GITHUB_CLIENT_SECRET", ""],
  ])("returns 503 with setup guidance when %s is not set", async (name) => {
    vi.stubEnv(name, "");
    const response = await authorizeGET(new Request(`${APP}/auth/github`));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe("OAUTH_NOT_CONFIGURED");
    expect(body.error.message).toContain("GITHUB_CLIENT_ID");
    expect(body.error.message).toContain("docs/GITHUB_OAUTH.md");
    expect(response.headers.get("location")).toBeNull();
  });
});

describe("GET /auth/github/callback — rejected requests", () => {
  it("rejects a state that does not match the cookie with 400 and creates no session", async () => {
    const { cookie } = await startLogin();
    const fetchMock = mockGithub();
    const response = await callback({ code: "test-code", state: "wrong-state" }, cookie);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("INVALID_STATE");
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoSessionCreated(response);
    expectStateCookieCleared(response);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("rejects a missing state cookie with 400 and creates no session", async () => {
    const { state } = await startLogin();
    const fetchMock = mockGithub();
    const response = await callback({ code: "test-code", state });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoSessionCreated(response);
  });

  it("rejects a missing state query parameter with 400 and creates no session", async () => {
    const { cookie } = await startLogin();
    const fetchMock = mockGithub();
    const response = await callback({ code: "test-code" }, cookie);
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoSessionCreated(response);
  });

  it("rejects a callback without code (400) and creates no session", async () => {
    const { state, cookie } = await startLogin();
    const fetchMock = mockGithub();
    const response = await callback({ state }, cookie);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("MISSING_CODE");
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoSessionCreated(response);
    expectStateCookieCleared(response);
  });

  it("rejects a GitHub error callback (user denied) with 400", async () => {
    const { state, cookie } = await startLogin();
    mockGithub();
    const response = await callback({ state, error: "access_denied" }, cookie);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("OAUTH_DENIED");
    await expectNoSessionCreated(response);
  });

  it.each([
    ["GitHub error body with HTTP 200", () => Response.json({ error: "bad_verification_code" })],
    ["HTTP 500", () => new Response("boom", { status: 500 })],
    ["network error", () => "throw" as const],
  ])("fails safely (502) when the token exchange fails: %s", async (_label, token) => {
    const { state, cookie } = await startLogin();
    const fetchMock = mockGithub({ token: token() });
    const response = await callback({ code: "test-code", state }, cookie);
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(JSON.parse(text).error.code).toBe("TOKEN_EXCHANGE_FAILED");
    expect(text).not.toContain(CLIENT_SECRET);
    expect(text).not.toContain("test-code");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expectNoSessionCreated(response);
    expectStateCookieCleared(response);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it.each([
    ["HTTP 401", () => new Response("Bad credentials", { status: 401 })],
    ["malformed body", () => Response.json({ login: "no-id" })],
    ["network error", () => "throw" as const],
  ])("fails safely (502) when the GitHub user lookup fails: %s", async (_label, user) => {
    const { state, cookie } = await startLogin();
    mockGithub({ user: user() });
    const response = await callback({ code: "test-code", state }, cookie);
    expect(response.status).toBe(502);
    const text = await response.text();
    expect(JSON.parse(text).error.code).toBe("USER_FETCH_FAILED");
    expect(text).not.toContain(ACCESS_TOKEN);
    expect(text).not.toContain(CLIENT_SECRET);
    await expectNoSessionCreated(response);
    expectStateCookieCleared(response);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("returns 503 when credentials disappear between authorize and callback", async () => {
    const { state, cookie } = await startLogin();
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    const fetchMock = mockGithub();
    const response = await callback({ code: "test-code", state }, cookie);
    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoSessionCreated(response);
  });
});

describe("GET /auth/github/callback — success", () => {
  it("exchanges the code, upserts the user, stores only the token hash and sets a secure session cookie", async () => {
    const { state, cookie } = await startLogin();
    const fetchMock = mockGithub();
    const response = await callback({ code: "test-code", state }, cookie);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${APP}/`);

    // Token exchange request
    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(tokenUrl).toBe("https://github.com/login/oauth/access_token");
    expect(tokenInit.method).toBe("POST");
    expect(new Headers(tokenInit.headers).get("accept")).toBe("application/json");
    expect(JSON.parse(String(tokenInit.body))).toMatchObject({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      code: "test-code",
      redirect_uri: `${APP}/auth/github/callback`,
    });
    // User lookup uses the access token
    const [userUrl, userInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(userUrl).toBe("https://api.github.com/user");
    expect(new Headers(userInit.headers).get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);

    const users = await UserModel.find().lean();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ githubId: 4242, username: "octocat", avatarUrl: "https://avatars.example/octocat.png" });
    expect(JSON.stringify(users[0])).not.toContain(ACCESS_TOKEN);

    const sessionRaw = setCookies(response).get("gp_session") ?? "";
    expect(sessionRaw).toMatch(/HttpOnly/);
    expect(sessionRaw).toMatch(/SameSite=Lax/);
    expect(sessionRaw).toMatch(/Path=\//);
    expect(sessionRaw).toMatch(/Max-Age=604800/);
    expect(sessionRaw).not.toMatch(/Secure/);
    const token = cookieValue(sessionRaw);
    expect(token.length).toBeGreaterThanOrEqual(43);

    const sessions = await SessionModel.find().lean();
    expect(sessions).toHaveLength(1);
    expect(String(sessions[0].userId)).toBe(String(users[0]._id));
    expect(sessions[0].tokenHash).toBe(hashToken(token));
    expect(sessions[0].tokenHash).not.toBe(token);
    expect(JSON.stringify(sessions)).not.toContain(token);
    expect(JSON.stringify(sessions)).not.toContain(ACCESS_TOKEN);
    const ttl = sessions[0].expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(7 * 24 * 3600 * 1000 - 60_000);
    expect(ttl).toBeLessThanOrEqual(7 * 24 * 3600 * 1000);

    expectStateCookieCleared(response);
  });

  it("adds Secure to the session cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { response } = await login();
    expect(setCookies(response).get("gp_session")).toMatch(/Secure/);
  });

  it("updates username/avatar on re-login without creating a duplicate user", async () => {
    await login(undefined, { id: 4242, login: "octocat", avatar_url: "https://avatars.example/old.png" });
    await login(undefined, { id: 4242, login: "octocat-renamed", avatar_url: "https://avatars.example/new.png" });
    const users = await UserModel.find().lean();
    expect(users).toHaveLength(1);
    expect(users[0]).toMatchObject({ githubId: 4242, username: "octocat-renamed", avatarUrl: "https://avatars.example/new.png" });
    expect(await SessionModel.countDocuments()).toBe(2);
  });

  it("redirects to a safe relative next path", async () => {
    const { response } = await login("/weeks?goal=1");
    expect(response.headers.get("location")).toBe(`${APP}/weeks?goal=1`);
  });

  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "evil.com", "javascript:alert(1)"])(
    "replaces the open-redirect attempt %s with /",
    async (next) => {
      const { response } = await login(next);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(`${APP}/`);
    },
  );

  it("ignores a tampered next value in the state cookie", async () => {
    const { state } = await startLogin();
    mockGithub();
    const response = await callback(
      { code: "test-code", state },
      `gp_oauth_state=${encodeURIComponent(`${state}.//evil.com`)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${APP}/`);
  });
});

describe("GET /api/auth/me", () => {
  it("returns 401 without a session cookie", async () => {
    const response = await meGET(new Request(`${APP}/api/auth/me`));
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("UNAUTHORIZED");
  });

  it("returns 401 for an unknown token", async () => {
    const response = await meGET(new Request(`${APP}/api/auth/me`, { headers: { cookie: "gp_session=not-a-real-token" } }));
    expect(response.status).toBe(401);
  });

  it("returns {id, username, avatarUrl} for a logged-in user", async () => {
    const { token } = await login();
    const response = await meGET(new Request(`${APP}/api/auth/me`, { headers: { cookie: `gp_session=${token}` } }));
    expect(response.status).toBe(200);
    const user = await UserModel.findOne({ githubId: 4242 }).lean();
    expect(await response.json()).toEqual({
      id: String(user?._id),
      username: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
    });
  });

  it("returns 401 for an expired session even before TTL cleanup runs", async () => {
    const { token } = await login();
    await SessionModel.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const response = await meGET(new Request(`${APP}/api/auth/me`, { headers: { cookie: `gp_session=${token}` } }));
    expect(response.status).toBe(401);
  });
});

describe("POST /auth/logout", () => {
  it("deletes the session document, expires the cookie and the same token is no longer authenticated", async () => {
    const { token } = await login();
    const other = await login();
    expect(await SessionModel.countDocuments()).toBe(2);

    const response = await logoutPOST(
      new Request(`${APP}/auth/logout`, { method: "POST", headers: { cookie: `gp_session=${token}` } }),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${APP}/`);
    const raw = setCookies(response).get("gp_session") ?? "";
    expect(raw).toMatch(/Max-Age=0/);
    expect(raw).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookieValue(raw)).toBe("");

    expect(await SessionModel.countDocuments({ tokenHash: hashToken(token) })).toBe(0);
    expect(await SessionModel.countDocuments({ tokenHash: hashToken(other.token) })).toBe(1);

    const me = await meGET(new Request(`${APP}/api/auth/me`, { headers: { cookie: `gp_session=${token}` } }));
    expect(me.status).toBe(401);
  });

  it("succeeds without a session cookie", async () => {
    const response = await logoutPOST(new Request(`${APP}/auth/logout`, { method: "POST" }));
    expect(response.status).toBe(303);
    expect(setCookies(response).get("gp_session")).toMatch(/Max-Age=0/);
  });
});

describe("browser navigations (Accept: text/html) get a 303 to /login?error=<code>", () => {
  const HTML = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

  async function htmlCallback(query: Record<string, string>, cookie?: string): Promise<Response> {
    const url = new URL(`${APP}/auth/github/callback`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const headers: Record<string, string> = { accept: HTML };
    if (cookie) headers.cookie = cookie;
    return callbackGET(new Request(url, { headers }));
  }

  function expectLoginError(response: Response, code: string) {
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe(APP);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("error")).toBe(code);
    expect(response.headers.get("cache-control")).toBe("no-store");
  }

  it("redirects /auth/github to /login?error=oauth_not_configured when credentials are missing", async () => {
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    const response = await authorizeGET(new Request(`${APP}/auth/github`, { headers: { accept: HTML } }));
    expectLoginError(response, "oauth_not_configured");
    expect(setCookies(response).has("gp_oauth_state")).toBe(false);
  });

  it("keeps the JSON 503 for clients that accept JSON", async () => {
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    const response = await authorizeGET(new Request(`${APP}/auth/github`, { headers: { accept: "application/json" } }));
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("OAUTH_NOT_CONFIGURED");
  });

  it("still redirects a configured /auth/github to GitHub (302) for browsers", async () => {
    const response = await authorizeGET(new Request(`${APP}/auth/github`, { headers: { accept: HTML } }));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize/);
  });

  it("invalid state -> invalid_state, clears the state cookie, creates no session", async () => {
    const { cookie } = await startLogin();
    const fetchMock = mockGithub();
    const response = await htmlCallback({ code: "test-code", state: "wrong-state" }, cookie);
    expectLoginError(response, "invalid_state");
    expect(fetchMock).not.toHaveBeenCalled();
    expectStateCookieCleared(response);
    await expectNoSessionCreated(response);
  });

  it("user denied -> oauth_denied", async () => {
    const { state, cookie } = await startLogin();
    mockGithub();
    const response = await htmlCallback({ state, error: "access_denied" }, cookie);
    expectLoginError(response, "oauth_denied");
    expectStateCookieCleared(response);
    await expectNoSessionCreated(response);
  });

  it("missing code -> missing_code", async () => {
    const { state, cookie } = await startLogin();
    mockGithub();
    const response = await htmlCallback({ state }, cookie);
    expectLoginError(response, "missing_code");
    expectStateCookieCleared(response);
    await expectNoSessionCreated(response);
  });

  it("credentials removed before callback -> oauth_not_configured", async () => {
    const { state, cookie } = await startLogin();
    vi.stubEnv("GITHUB_CLIENT_SECRET", "");
    mockGithub();
    const response = await htmlCallback({ code: "test-code", state }, cookie);
    expectLoginError(response, "oauth_not_configured");
    expectStateCookieCleared(response);
    await expectNoSessionCreated(response);
  });

  it.each([
    ["token exchange", { token: new Response("boom", { status: 500 }) }, "token_exchange_failed"],
    ["user lookup", { user: new Response("Bad credentials", { status: 401 }) }, "user_fetch_failed"],
  ] as const)("GitHub %s failure (502 for API clients) -> %s, without leaking details", async (_label, options, code) => {
    const { state, cookie } = await startLogin();
    mockGithub(options);
    const response = await htmlCallback({ code: "test-code", state }, cookie);
    expectLoginError(response, code);
    const location = response.headers.get("location") ?? "";
    expect(location).not.toContain("test-code");
    expect(location).not.toContain(CLIENT_SECRET);
    expect(location).not.toContain(ACCESS_TOKEN);
    expectStateCookieCleared(response);
    await expectNoSessionCreated(response);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("unexpected failure -> login_failed", async () => {
    const { state, cookie } = await startLogin();
    mockGithub();
    vi.spyOn(SessionModel, "create").mockRejectedValueOnce(new Error("db down with secret details"));
    const response = await htmlCallback({ code: "test-code", state }, cookie);
    expectLoginError(response, "login_failed");
    expect(response.headers.get("location")).not.toContain("secret");
    expectStateCookieCleared(response);
    expect(setCookies(response).has("gp_session")).toBe(false);
  });

  it("a successful browser login still redirects to next with a session cookie", async () => {
    const { state, cookie } = await startLogin("/goals");
    mockGithub();
    const response = await htmlCallback({ code: "test-code", state }, cookie);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`${APP}/goals`);
    expect(setCookies(response).has("gp_session")).toBe(true);
  });
});

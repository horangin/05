import { timingSafeEqual } from "node:crypto";
import { errorResponse } from "@/lib/api";
import { appBaseUrl, getGithubCredentials, githubRedirectUri, sessionTtlMs } from "@/lib/auth/config";
import { clearCookie, OAUTH_STATE_COOKIE, readCookie, serializeCookie, SESSION_COOKIE } from "@/lib/auth/cookies";
import { exchangeCode, fetchGithubUser, GithubAuthError } from "@/lib/auth/github";
import { absoluteAppUrl, loginErrorRedirect, redirectResponse, wantsHtml } from "@/lib/auth/redirect";
import { createSession, upsertGithubUser } from "@/lib/auth/session";

function statesMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Every failure response also deletes the state cookie and never creates a session. Browser navigations get a 303 to
 * /login?error=<code>; other clients keep the JSON error body and status.
 */
function fail(request: Request, status: number, code: string, message: string): Response {
  if (wantsHtml(request)) return loginErrorRedirect(appBaseUrl(request), code, [clearCookie(OAUTH_STATE_COOKIE)]);
  const response = errorResponse(status, code, message);
  response.headers.append("Set-Cookie", clearCookie(OAUTH_STATE_COOKIE));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const cookieValue = readCookie(request, OAUTH_STATE_COOKIE) ?? "";
  const separator = cookieValue.indexOf(".");
  const expectedState = separator === -1 ? cookieValue : cookieValue.slice(0, separator);
  const next = separator === -1 ? "/" : cookieValue.slice(separator + 1);
  const state = params.get("state") ?? "";

  if (!expectedState || !state || !statesMatch(expectedState, state)) {
    return fail(request, 400, "INVALID_STATE", "로그인 요청이 유효하지 않거나 만료되었습니다. 다시 로그인해 주세요.");
  }
  if (params.get("error")) {
    return fail(request, 400, "OAUTH_DENIED", "GitHub 로그인이 취소되었거나 거부되었습니다.");
  }
  const credentials = getGithubCredentials();
  if (!credentials) {
    return fail(request, 503, "OAUTH_NOT_CONFIGURED", "GitHub 로그인이 설정되지 않았습니다. docs/GITHUB_OAUTH.md 를 참고하세요.");
  }
  const code = params.get("code");
  if (!code) {
    return fail(request, 400, "MISSING_CODE", "GitHub 인가 코드가 없습니다. 다시 로그인해 주세요.");
  }

  try {
    const accessToken = await exchangeCode(credentials, code, githubRedirectUri(request));
    const githubUser = await fetchGithubUser(accessToken);
    const userId = await upsertGithubUser(githubUser);
    const { token } = await createSession(userId);

    const sessionCookie = serializeCookie(SESSION_COOKIE, token, { maxAgeSeconds: Math.floor(sessionTtlMs() / 1000) });
    return redirectResponse(absoluteAppUrl(appBaseUrl(request), next), 302, [
      sessionCookie,
      clearCookie(OAUTH_STATE_COOKIE),
    ]);
  } catch (error) {
    if (error instanceof GithubAuthError) return fail(request, 502, error.code, error.message);
    // Do not echo internal errors: they could contain request details.
    return fail(request, 500, "LOGIN_FAILED", "로그인 처리 중 오류가 발생했습니다.");
  }
}

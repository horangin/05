import { randomBytes } from "node:crypto";
import { errorResponse } from "@/lib/api";
import { appBaseUrl, getGithubCredentials, githubRedirectUri } from "@/lib/auth/config";
import { OAUTH_STATE_COOKIE, OAUTH_STATE_MAX_AGE_SECONDS, serializeCookie } from "@/lib/auth/cookies";
import { buildAuthorizeUrl } from "@/lib/auth/github";
import { loginErrorRedirect, redirectResponse, safeNext, wantsHtml } from "@/lib/auth/redirect";

/** Starts the GitHub OAuth web flow: stores a random state (+ validated `next`) in an httpOnly cookie and redirects to GitHub. */
export async function GET(request: Request): Promise<Response> {
  const credentials = getGithubCredentials();
  if (!credentials) {
    if (wantsHtml(request)) return loginErrorRedirect(appBaseUrl(request), "OAUTH_NOT_CONFIGURED");
    return errorResponse(
      503,
      "OAUTH_NOT_CONFIGURED",
      "GitHub 로그인이 설정되지 않았습니다. GITHUB_CLIENT_ID 와 GITHUB_CLIENT_SECRET 을 .env.local 에 설정하세요 (docs/GITHUB_OAUTH.md 참고).",
    );
  }

  const state = randomBytes(32).toString("base64url");
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  const location = buildAuthorizeUrl(credentials.clientId, githubRedirectUri(request), state);
  // base64url never contains ".", so the cookie value splits unambiguously into state and next.
  const stateCookie = serializeCookie(OAUTH_STATE_COOKIE, `${state}.${next}`, {
    maxAgeSeconds: OAUTH_STATE_MAX_AGE_SECONDS,
  });
  return redirectResponse(location, 302, [stateCookie]);
}

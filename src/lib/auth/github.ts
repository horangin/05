import { z } from "zod";
import { GITHUB_SCOPE, githubApiBaseUrl, githubOAuthBaseUrl, type GithubOAuthCredentials } from "./config";

/** Failure while talking to GitHub. Messages never include tokens, codes or secrets. */
export class GithubAuthError extends Error {
  constructor(
    readonly code: "TOKEN_EXCHANGE_FAILED" | "USER_FETCH_FAILED",
    message: string,
  ) {
    super(message);
    this.name = "GithubAuthError";
  }
}

export interface GithubUser {
  id: number;
  login: string;
  avatarUrl: string;
}

export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(`${githubOAuthBaseUrl()}/login/oauth/authorize`);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", GITHUB_SCOPE);
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "true");
  return url.toString();
}

const tokenResponseSchema = z.object({ access_token: z.string().min(1) });

/** Exchanges the authorization code for an access token. GitHub reports errors with HTTP 200 + `error`, so the body is validated. */
export async function exchangeCode(
  credentials: GithubOAuthCredentials,
  code: string,
  redirectUri: string,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`${githubOAuthBaseUrl()}/login/oauth/access_token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        code,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });
  } catch {
    throw new GithubAuthError("TOKEN_EXCHANGE_FAILED", "GitHub 토큰 교환 요청에 실패했습니다.");
  }
  if (!response.ok) {
    throw new GithubAuthError("TOKEN_EXCHANGE_FAILED", `GitHub 토큰 교환이 실패했습니다 (HTTP ${response.status}).`);
  }
  const parsed = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new GithubAuthError("TOKEN_EXCHANGE_FAILED", "GitHub 가 access token 을 발급하지 않았습니다.");
  }
  return parsed.data.access_token;
}

const githubUserSchema = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  avatar_url: z.string().nullish(),
});

/** Fetches the authenticated GitHub user. The access token is only used for this call and never stored. */
export async function fetchGithubUser(accessToken: string): Promise<GithubUser> {
  let response: Response;
  try {
    response = await fetch(`${githubApiBaseUrl()}/user`, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "goal-planner",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      cache: "no-store",
    });
  } catch {
    throw new GithubAuthError("USER_FETCH_FAILED", "GitHub 사용자 조회 요청에 실패했습니다.");
  }
  if (!response.ok) {
    throw new GithubAuthError("USER_FETCH_FAILED", `GitHub 사용자 조회가 실패했습니다 (HTTP ${response.status}).`);
  }
  const parsed = githubUserSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    throw new GithubAuthError("USER_FETCH_FAILED", "GitHub 사용자 정보 형식이 올바르지 않습니다.");
  }
  return { id: parsed.data.id, login: parsed.data.login, avatarUrl: parsed.data.avatar_url ?? "" };
}

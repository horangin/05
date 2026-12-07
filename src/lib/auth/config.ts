// All values are read from process.env at call time so tests and deployments can change them without reloading modules.

export const DEFAULT_GITHUB_OAUTH_BASE_URL = "https://github.com";
export const DEFAULT_GITHUB_API_BASE_URL = "https://api.github.com";
export const DEFAULT_SESSION_TTL_DAYS = 7;
export const GITHUB_SCOPE = "read:user";

export interface GithubOAuthCredentials {
  clientId: string;
  clientSecret: string;
}

/** Returns the OAuth App credentials, or null when either value is missing. */
export function getGithubCredentials(): GithubOAuthCredentials | null {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

export function githubOAuthBaseUrl(): string {
  return trimTrailingSlash(process.env.GITHUB_OAUTH_BASE_URL?.trim() || DEFAULT_GITHUB_OAUTH_BASE_URL);
}

export function githubApiBaseUrl(): string {
  return trimTrailingSlash(process.env.GITHUB_API_BASE_URL?.trim() || DEFAULT_GITHUB_API_BASE_URL);
}

/** App origin: APP_BASE_URL when set, otherwise the origin of the incoming request. */
export function appBaseUrl(request: Request): string {
  const configured = process.env.APP_BASE_URL?.trim();
  return configured ? new URL(configured).origin : new URL(request.url).origin;
}

export function githubRedirectUri(request: Request): string {
  return `${appBaseUrl(request)}/auth/github/callback`;
}

export function sessionTtlMs(): number {
  const days = Number(process.env.SESSION_TTL_DAYS);
  const ttlDays = Number.isFinite(days) && days > 0 ? days : DEFAULT_SESSION_TTL_DAYS;
  return ttlDays * 24 * 60 * 60 * 1000;
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

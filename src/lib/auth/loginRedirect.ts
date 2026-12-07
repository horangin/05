import { safeNext } from "./redirect";

/** App pages that need a login. Each prefix also covers its sub-paths ("/weeks" -> "/weeks/abc"). */
export const PROTECTED_PAGE_PREFIXES = ["/goals", "/weeks", "/today", "/dashboard"] as const;

function isProtectedPage(pathname: string): boolean {
  if (pathname === "/") return true;
  return PROTECTED_PAGE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Optimistic check used by src/proxy.ts: only the presence of the session cookie is looked at, not its validity.
 * A stale or forged cookie passes here; the real authorization is the API, which answers 401 UNAUTHORIZED for any
 * request without a valid session (src/lib/api.ts handle()), and the client then sends the user to /login.
 * /login, /auth/**, /api/**, Next assets and any other path are never redirected (allow-list of protected pages).
 */
export function shouldRedirectToLogin(pathname: string, hasSessionCookie: boolean): boolean {
  if (hasSessionCookie) return false;
  return isProtectedPage(pathname);
}

/**
 * "/login?next=<path+query>" for the requested page. The next value goes through the same safeNext rule as
 * /auth/github, so an abnormal pathname such as "//evil.com" degrades to "/" instead of an off-site target.
 */
export function buildLoginRedirect(pathname: string, search = ""): string {
  const next = safeNext(`${pathname}${search}`);
  return next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}

/**
 * Returns `next` when it is a same-origin relative path, otherwise "/".
 * Rejects protocol-relative ("//evil.com", "/\evil.com"), absolute URLs and control characters (open redirect guard).
 */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/")) return "/";
  if (next.startsWith("//") || next.startsWith("/\\")) return "/";
  // Browsers normalise "\" to "/" and strip tabs/newlines, which could turn a path into a host.
  if (next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return "/";
  return next;
}

/** Builds an absolute same-origin URL for a validated relative path. */
export function absoluteAppUrl(base: string, next: string): string {
  const url = new URL(safeNext(next), base);
  return url.origin === new URL(base).origin ? url.toString() : new URL("/", base).toString();
}

/** True for browser page navigations (Accept includes text/html). API clients and tests without Accept get JSON. */
export function wantsHtml(request: Request): boolean {
  return (request.headers.get("accept") ?? "").includes("text/html");
}

/**
 * 303 to the login screen with a fixed lower-case error code (e.g. INVALID_STATE -> /login?error=invalid_state).
 * The login page only shows messages mapped from known codes, never the raw query value.
 */
export function loginErrorRedirect(base: string, code: string, setCookies: string[] = []): Response {
  const url = new URL("/login", base);
  url.searchParams.set("error", code.toLowerCase());
  return redirectResponse(url.toString(), 303, setCookies);
}

export function redirectResponse(location: string, status = 302, setCookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const cookie of setCookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
}

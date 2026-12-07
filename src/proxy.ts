import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/cookies";
import { buildLoginRedirect, shouldRedirectToLogin } from "@/lib/auth/loginRedirect";

/**
 * Sends logged-out page requests to /login?next=<original path>.
 * This is an optimistic check on the cookie's presence only (no DB lookup here); the final authorization is the
 * API's 401 UNAUTHORIZED, which the client turns into a /login navigation (src/lib/http.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (!shouldRedirectToLogin(pathname, request.cookies.has(SESSION_COOKIE))) return NextResponse.next();
  return NextResponse.redirect(new URL(buildLoginRedirect(pathname, search), request.url));
}

// Only the protected pages run the proxy: /login, /auth/**, /api/**, /_next/** and static files never match.
// Keep in sync with PROTECTED_PAGE_PREFIXES (pinned by src/proxy.test.ts).
export const config = {
  matcher: ["/", "/goals/:path*", "/weeks/:path*", "/today/:path*", "/dashboard/:path*"],
};

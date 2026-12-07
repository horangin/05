/** Full-page navigation, kept in one object so tests can spy on it (jsdom does not implement navigation). */
export const navigation = {
  assign(url: string): void {
    window.location.assign(url);
  },
};

let loginRedirectStarted = false;

/**
 * Sends the browser to /login?next=<current path>. Returns true when a navigation is (already) under way.
 * Does nothing on /login itself (no redirect loop) and only navigates once even if many requests fail together.
 */
export function navigateToLogin(): boolean {
  if (typeof window === "undefined") return false;
  if (loginRedirectStarted) return true;
  const { pathname, search } = window.location;
  if (pathname === "/login") return false;
  loginRedirectStarted = true;
  navigation.assign(`/login?next=${encodeURIComponent(`${pathname}${search}`)}`);
  return true;
}

/** Clears the once-only guard. A real navigation unloads the page, so only tests need this. */
export function resetLoginRedirect(): void {
  loginRedirectStarted = false;
}

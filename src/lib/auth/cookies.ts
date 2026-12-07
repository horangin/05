import { isProduction } from "./config";

export const SESSION_COOKIE = "gp_session";
export const OAUTH_STATE_COOKIE = "gp_oauth_state";
export const OAUTH_STATE_MAX_AGE_SECONDS = 10 * 60;

interface CookieOptions {
  maxAgeSeconds: number;
}

/** Serialises an httpOnly, SameSite=Lax, path=/ cookie (Secure in production). */
export function serializeCookie(name: string, value: string, { maxAgeSeconds }: CookieOptions): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", `Max-Age=${maxAgeSeconds}`, "HttpOnly", "SameSite=Lax"];
  if (maxAgeSeconds <= 0) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  if (isProduction()) parts.push("Secure");
  return parts.join("; ");
}

export function clearCookie(name: string): string {
  return serializeCookie(name, "", { maxAgeSeconds: 0 });
}

/** Reads a single cookie value from the request Cookie header. */
export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const raw = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return null;
    }
  }
  return null;
}

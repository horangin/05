import { errorResponse } from "@/lib/api";
import { appBaseUrl } from "@/lib/auth/config";
import { clearCookie, SESSION_COOKIE } from "@/lib/auth/cookies";
import { redirectResponse } from "@/lib/auth/redirect";
import { deleteSession } from "@/lib/auth/session";

/** Deletes the session document and expires the cookie, then redirects home (303 so the browser follows with GET). */
export async function POST(request: Request): Promise<Response> {
  try {
    await deleteSession(request);
  } catch {
    return errorResponse(500, "LOGOUT_FAILED", "로그아웃 처리 중 오류가 발생했습니다.");
  }
  return redirectResponse(new URL("/", appBaseUrl(request)).toString(), 303, [clearCookie(SESSION_COOKIE)]);
}

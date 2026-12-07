import { errorResponse } from "@/lib/api";
import { getSessionUser } from "@/lib/auth/session";

export async function GET(request: Request): Promise<Response> {
  let user;
  try {
    user = await getSessionUser(request);
  } catch {
    return errorResponse(500, "INTERNAL_ERROR", "서버 오류가 발생했습니다.");
  }
  if (!user) return errorResponse(401, "UNAUTHORIZED", "로그인이 필요합니다.");
  return Response.json(user, { headers: { "Cache-Control": "no-store" } });
}

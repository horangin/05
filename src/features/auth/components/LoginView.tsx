"use client";

import { useEffect } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";
import { safeNext } from "@/lib/auth/redirect";
import { navigation } from "@/lib/navigation";

const GENERIC_ERROR = "로그인 중 알 수 없는 오류가 발생했습니다. 다시 시도해 주세요.";
const AUTH_FAILED = "GitHub 인증에 실패했습니다. 잠시 후 다시 시도해 주세요.";

/** Error codes the /auth/github routes redirect with (lower-cased), mapped to fixed messages. */
const ERROR_MESSAGES: Record<string, string> = {
  oauth_not_configured:
    "로그인 설정이 아직 되어 있지 않습니다. 관리자가 GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET 을 설정해야 합니다 (docs/GITHUB_OAUTH.md 참고).",
  invalid_state: "로그인 요청이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.",
  oauth_denied: "GitHub 로그인이 취소되었거나 거부되었습니다.",
  missing_code: "GitHub 에서 인가 코드를 받지 못했습니다. 다시 로그인해 주세요.",
  token_exchange_failed: AUTH_FAILED,
  user_fetch_failed: AUTH_FAILED,
  login_failed: "로그인 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
};

/** Only mapped messages are shown; the raw query value is never rendered (no reflection of arbitrary text). */
export function loginErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return Object.hasOwn(ERROR_MESSAGES, code) ? ERROR_MESSAGES[code] : GENERIC_ERROR;
}

export function loginHref(next: string): string {
  const safe = safeNext(next);
  return safe === "/" ? "/auth/github" : `/auth/github?next=${encodeURIComponent(safe)}`;
}

export function LoginView({ next, error }: { next?: string | null; error?: string | null }) {
  const { data: user } = useCurrentUser();
  const target = safeNext(next);
  const message = loginErrorMessage(error);

  useEffect(() => {
    if (user) navigation.assign(target);
  }, [user, target]);

  return (
    <section>
      <h1>로그인</h1>
      <p>GitHub 계정으로 로그인하면 본인의 목표와 할 일만 볼 수 있습니다.</p>
      {message && <ErrorMessage message={message} />}
      <p>
        <a href={loginHref(target)} className="btn btn--primary">
          GitHub 로 로그인
        </a>
      </p>
    </section>
  );
}

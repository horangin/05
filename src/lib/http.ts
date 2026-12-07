import { navigateToLogin } from "@/lib/navigation";

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Default true. /api/auth/me passes false: its 401 just means "not logged in". */
  redirectOnUnauthorized?: boolean;
}

/**
 * JSON fetch wrapper. Non-2xx responses throw ApiClientError built from the API error body.
 * 401 UNAUTHORIZED sends the browser to /login instead: the promise then never settles, so screens keep their
 * loading state rather than flashing an error while the page unloads. On /login itself it throws as usual.
 */
export async function request<T>(url: string, init?: RequestOptions): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: init?.method ?? "GET",
      headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiClientError(0, "NETWORK_ERROR", "서버에 연결할 수 없습니다.");
  }

  if (!response.ok) {
    let body: ErrorBody = {};
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      // non-JSON error body: fall through to the generic message
    }
    const unauthorized = response.status === 401 && body.error?.code === "UNAUTHORIZED";
    if (unauthorized && init?.redirectOnUnauthorized !== false && navigateToLogin()) {
      return new Promise<T>(() => {});
    }
    throw new ApiClientError(
      response.status,
      body.error?.code ?? "UNKNOWN",
      body.error?.message ?? "요청을 처리하지 못했습니다.",
      body.error?.details,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function toQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
}

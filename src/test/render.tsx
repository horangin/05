import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";

/** Renders a component inside a fresh QueryClientProvider (no retries, no cache sharing between tests). */
export function renderWithClient(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { client, ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>) };
}

export interface MockRequest {
  method: string;
  url: string;
  body: unknown;
}

export interface MockResponse {
  status?: number;
  body?: unknown;
}

/**
 * Replaces global fetch with a router function. Returns the vi.fn so tests can assert on calls.
 * Unhandled requests fail loudly with a 500 so missing routes are visible in test output.
 */
export function mockFetch(route: (request: MockRequest) => MockResponse | undefined) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    const result = route({ method, url, body }) ?? {
      status: 500,
      body: { error: { code: "UNMOCKED", message: `unmocked ${method} ${url}` } },
    };
    const status = result.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(result.body ?? null), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

/** Calls recorded by a mockFetch spy, decoded into method/url/body. */
export function fetchCalls(fn: ReturnType<typeof mockFetch>): MockRequest[] {
  return fn.mock.calls.map(([input, init]) => ({
    method: init?.method ?? "GET",
    url: typeof input === "string" ? input : input.toString(),
    body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
  }));
}

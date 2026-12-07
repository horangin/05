import { ApiClientError, request } from "@/lib/http";

export interface CurrentUser {
  id: string;
  username: string;
  avatarUrl: string;
}

export const authApi = {
  /** The logged-in user, or null when not logged in (401 here is a normal answer, not a reason to redirect). */
  me: async (): Promise<CurrentUser | null> => {
    try {
      return await request<CurrentUser>("/api/auth/me", { redirectOnUnauthorized: false });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) return null;
      throw error;
    }
  },
  /**
   * POST /auth/logout answers 303 to "/"; redirect "manual" keeps fetch from following it (the browser still applies
   * the Set-Cookie that expires the session). Resolves true when the server accepted the logout.
   */
  logout: async (): Promise<boolean> => {
    const response = await fetch("/auth/logout", { method: "POST", redirect: "manual" });
    return response.type === "opaqueredirect" || (response.status >= 200 && response.status < 400);
  },
};

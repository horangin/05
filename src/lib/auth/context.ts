import { AsyncLocalStorage } from "node:async_hooks";
import { Types } from "mongoose";

/**
 * Per-request owner scope read by the userScope Mongoose plugin.
 * - user: every Goal/WeeklyPlan/Task query and write is limited to this user.
 * - unscoped: explicit escape hatch (tests, migration scripts) that skips the scope.
 * With no scope at all the plugin fails closed (throws) instead of touching every user's data.
 */
export type UserScope = { readonly kind: "user"; readonly userId: Types.ObjectId } | { readonly kind: "unscoped" };

const storage = new AsyncLocalStorage<UserScope>();

const UNSCOPED: UserScope = Object.freeze({ kind: "unscoped" });

/** Runs `fn` with every scoped model limited to `userId`. Awaited inside the scope so thenable queries execute in it. */
export async function runWithUser<T>(userId: string | Types.ObjectId, fn: () => T | Promise<T>): Promise<T> {
  if (!Types.ObjectId.isValid(userId)) throw new Error("runWithUser: 유효한 사용자 ObjectId 가 아닙니다.");
  const scope: UserScope = Object.freeze({ kind: "user", userId: new Types.ObjectId(String(userId)) });
  return storage.run(scope, async () => await fn());
}

/** Current scope, or undefined when no scope was established (the plugin rejects that case). */
export function currentScope(): UserScope | undefined {
  return storage.getStore();
}

/** Id of the user the current code runs as, or null outside a user scope. */
export function currentUserId(): Types.ObjectId | null {
  const scope = storage.getStore();
  return scope?.kind === "user" ? scope.userId : null;
}

/**
 * Escape hatch: runs `fn` without the owner scope (sees and writes every user's documents).
 * Only for test helpers and migration scripts. Server code (src/app, src/lib, src/models, src/features,
 * src/components) must never import it; eslint no-restricted-imports and src/lib/auth/scope-guard.test.ts enforce it.
 */
export async function withoutUserScope<T>(fn: () => T | Promise<T>): Promise<T> {
  return storage.run(UNSCOPED, async () => await fn());
}

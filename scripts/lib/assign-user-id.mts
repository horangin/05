import type { Connection, Types } from "mongoose";

/**
 * AUTH-003 migration: gives legacy Goal / WeeklyPlan / Task documents (stored before AUTH-002, so without userId)
 * to one GitHub user.
 *
 * This is the ONLY file allowed to bypass the userScope plugin (src/models/userScope.ts). It talks to the driver
 * collections directly because legacy documents are invisible to scoped queries, and because the app models cannot be
 * loaded by plain Node (they use the "@/" alias). The bypass is kept narrow: it only ever writes `userId` on documents
 * whose userId is missing or null. eslint.config.mjs and src/lib/auth/scope-guard.test.ts name this file as their
 * single exception.
 */

/** Collection names of the app models (asserted against the compiled Mongoose models in the tests). */
export const COLLECTIONS = {
  users: "users",
  goals: "goals",
  weeklyPlans: "weeklyplans",
  tasks: "tasks",
} as const;

export type OwnedCollection = "goals" | "weeklyPlans" | "tasks";

/** Order the migration writes in. Each step only reads its own collection, so any order ends in the same state. */
export const OWNED_COLLECTIONS: readonly OwnedCollection[] = ["goals", "weeklyPlans", "tasks"];

/** Matches documents without an owner: field absent or explicitly null. Documents with any other userId never match. */
export const LEGACY_FILTER = { $or: [{ userId: { $exists: false } }, { userId: null }] };

export const LOGIN_FIRST_HINT = "먼저 앱(http://localhost:3000)에 GitHub 로 한 번 로그인해 사용자를 만든 뒤 다시 실행하세요.";

/** Expected failure (bad input, missing / ambiguous user). Nothing has been written when it is thrown. */
export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

export interface TargetUser {
  id: Types.ObjectId;
  username: string;
  githubId: number;
}

export interface CollectionResult {
  /** Legacy documents found (dry run) or matched by the update. */
  matched: number;
  /** Documents written. Always 0 in a dry run. */
  modified: number;
}

export interface MigrationResult {
  user: TargetUser;
  dryRun: boolean;
  counts: Record<OwnedCollection, CollectionResult>;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Finds the user by GitHub username, case-insensitively (GitHub logins are case-insensitive). Several users whose
 * usernames differ only in case are ambiguous and rejected instead of guessing.
 */
export async function findTargetUser(connection: Connection, rawUsername: string): Promise<TargetUser> {
  const username = rawUsername.trim();
  if (!username) throw new MigrationError("GitHub username 이 비어 있습니다.");

  const candidates = await connection
    .collection(COLLECTIONS.users)
    .find({ username: { $regex: `^${escapeRegExp(username)}$`, $options: "i" } })
    .project<{ _id: Types.ObjectId; username: string; githubId: number }>({ username: 1, githubId: 1 })
    .sort({ _id: 1 })
    .toArray();

  if (candidates.length === 0) {
    throw new MigrationError(`GitHub 사용자 "${username}" 를 DB 에서 찾을 수 없습니다. ${LOGIN_FIRST_HINT}`);
  }
  if (candidates.length > 1) {
    const list = candidates.map((user) => `${user.username} (githubId ${user.githubId}, id ${String(user._id)})`).join(", ");
    throw new MigrationError(
      `GitHub username "${username}" 와 대소문자만 다른 사용자가 여러 명입니다: ${list}. 어느 사용자인지 모호하므로 아무것도 바꾸지 않았습니다.`,
    );
  }
  const [user] = candidates;
  return { id: user._id, username: user.username, githubId: user.githubId };
}

/**
 * Sets userId on every Goal / WeeklyPlan / Task that has none. Idempotent (the filter excludes migrated documents, so
 * a rerun, also after an interrupted run, changes 0 documents) and never touches documents that already have an
 * owner. With dryRun it only counts.
 */
export async function assignUserId(
  connection: Connection,
  options: { username: string; dryRun: boolean },
): Promise<MigrationResult> {
  const user = await findTargetUser(connection, options.username);
  const counts = {} as Record<OwnedCollection, CollectionResult>;
  for (const key of OWNED_COLLECTIONS) {
    const collection = connection.collection(COLLECTIONS[key]);
    if (options.dryRun) {
      counts[key] = { matched: await collection.countDocuments(LEGACY_FILTER), modified: 0 };
    } else {
      const result = await collection.updateMany(LEGACY_FILTER, { $set: { userId: user.id } });
      counts[key] = { matched: result.matchedCount, modified: result.modifiedCount };
    }
  }
  return { user, dryRun: options.dryRun, counts };
}

export interface LinkReport {
  /** Child and parent have different owners. */
  mismatched: number;
  /** The parent id points at no document. */
  orphaned: number;
  /** Up to SAMPLE_LIMIT ids of mismatched children. */
  mismatchedSample: string[];
}

export interface IntegrityReport {
  /** weeklyPlan.userId vs goal.userId (via weeklyPlan.goalId). */
  weeklyPlanGoal: LinkReport;
  /** task.userId vs weeklyPlan.userId (via task.weeklyPlanId). */
  taskWeeklyPlan: LinkReport;
}

const SAMPLE_LIMIT = 5;

async function checkLink(
  connection: Connection,
  child: OwnedCollection,
  parent: OwnedCollection,
  foreignKey: string,
  assumedOwner: Types.ObjectId | null,
): Promise<LinkReport> {
  // Legacy documents count as owned by `assumedOwner` (dry-run preview); otherwise a missing owner stays null.
  const owner = (path: unknown) => ({ $ifNull: [path, assumedOwner] });
  const [facet] = await connection
    .collection(COLLECTIONS[child])
    .aggregate<{ orphaned: { n: number }[]; mismatched: { n: number }[]; sample: { _id: Types.ObjectId }[] }>([
      { $lookup: { from: COLLECTIONS[parent], localField: foreignKey, foreignField: "_id", as: "parent" } },
      {
        $project: {
          orphan: { $eq: [{ $size: "$parent" }, 0] },
          childOwner: owner("$userId"),
          parentOwner: owner({ $first: "$parent.userId" }),
        },
      },
      {
        $facet: {
          orphaned: [{ $match: { orphan: true } }, { $count: "n" }],
          mismatched: [
            { $match: { orphan: false, $expr: { $ne: ["$childOwner", "$parentOwner"] } } },
            { $count: "n" },
          ],
          sample: [
            { $match: { orphan: false, $expr: { $ne: ["$childOwner", "$parentOwner"] } } },
            { $sort: { _id: 1 } },
            { $limit: SAMPLE_LIMIT },
            { $project: { _id: 1 } },
          ],
        },
      },
    ])
    .toArray();
  return {
    mismatched: facet?.mismatched[0]?.n ?? 0,
    orphaned: facet?.orphaned[0]?.n ?? 0,
    mismatchedSample: (facet?.sample ?? []).map((doc) => String(doc._id)),
  };
}

/**
 * Read-only referential check: does every weekly plan have the same owner as its goal, and every task the same owner
 * as its weekly plan? Mismatches (e.g. a legacy plan under a goal that already belonged to someone else) are only
 * reported; the migration never re-parents or re-owns anything. Pass `assumeLegacyOwner` to preview the state a real
 * run would produce (dry run).
 */
export async function verifyOwnerIntegrity(
  connection: Connection,
  options: { assumeLegacyOwner?: Types.ObjectId } = {},
): Promise<IntegrityReport> {
  const assumed = options.assumeLegacyOwner ?? null;
  return {
    weeklyPlanGoal: await checkLink(connection, "weeklyPlans", "goals", "goalId", assumed),
    taskWeeklyPlan: await checkLink(connection, "tasks", "weeklyPlans", "weeklyPlanId", assumed),
  };
}

/** "mongodb+srv://user:pw@host/db?x" -> "mongodb+srv://host" (no credentials, path or options). */
export function maskMongoUri(uri: string): string {
  const match = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^@/?#]*@)?([^/?#]*)/i.exec(uri.trim());
  return match ? `${match[1]}${match[2] || "?"}` : "(알 수 없는 형식의 URI)";
}

/** Removes the URI and its user-info part from a message (driver errors may echo them). */
export function redactUri(message: string, uri: string): string {
  let safe = message.split(uri).join(maskMongoUri(uri));
  const userInfo = /^[a-z][a-z0-9+.-]*:\/\/([^@/?#]*)@/i.exec(uri.trim())?.[1];
  if (userInfo) {
    for (const secret of [userInfo, ...userInfo.split(":"), ...userInfo.split(":").map(safeDecode)]) {
      if (secret) safe = safe.split(secret).join("***");
    }
  }
  return safe;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

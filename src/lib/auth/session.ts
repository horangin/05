import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { SessionModel } from "@/models/Session";
import { UserModel } from "@/models/User";
import { sessionTtlMs } from "./config";
import { readCookie, SESSION_COOKIE } from "./cookies";
import type { GithubUser } from "./github";

export interface SessionUser {
  id: string;
  username: string;
  avatarUrl: string;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates or refreshes the user identified by the GitHub id (no duplicates on re-login). */
export async function upsertGithubUser(githubUser: GithubUser): Promise<mongoose.Types.ObjectId> {
  await connectDB();
  const user = await UserModel.findOneAndUpdate(
    { githubId: githubUser.id },
    { $set: { username: githubUser.login, avatarUrl: githubUser.avatarUrl }, $setOnInsert: { githubId: githubUser.id } },
    { upsert: true, returnDocument: "after", runValidators: true },
  );
  return user._id;
}

/** Stores only the sha256 hash; the returned plaintext token goes into the cookie. */
export async function createSession(userId: mongoose.Types.ObjectId): Promise<{ token: string; expiresAt: Date }> {
  await connectDB();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionTtlMs());
  await SessionModel.create({ userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

/** Resolves the logged-in user from the session cookie, or null when absent, unknown or expired. */
export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  await connectDB();
  // TTL cleanup runs periodically, so expiry is also checked here.
  const session = await SessionModel.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).lean();
  if (!session) return null;
  const user = await UserModel.findById(session.userId).lean();
  if (!user) return null;
  return { id: String(user._id), username: user.username, avatarUrl: user.avatarUrl ?? "" };
}

/** Deletes the session document matching the request's cookie token (no-op when there is none). */
export async function deleteSession(request: Request): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  await connectDB();
  await SessionModel.deleteOne({ tokenHash: hashToken(token) });
}

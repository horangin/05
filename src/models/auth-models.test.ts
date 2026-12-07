import mongoose from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { SessionModel } from "./Session";
import { UserModel } from "./User";

beforeAll(async () => {
  await startTestMongo();
  await UserModel.syncIndexes();
  await SessionModel.syncIndexes();
});
afterEach(clearTestMongo);
afterAll(stopTestMongo);

describe("User model", () => {
  it("stores githubId, username and avatarUrl with timestamps", async () => {
    const user = await UserModel.create({ githubId: 1, username: "octocat", avatarUrl: "https://avatars.example/1.png" });
    expect(user).toMatchObject({ githubId: 1, username: "octocat", avatarUrl: "https://avatars.example/1.png" });
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it("enforces a unique githubId", async () => {
    await UserModel.create({ githubId: 1, username: "a" });
    await expect(UserModel.create({ githubId: 1, username: "b" })).rejects.toMatchObject({ code: 11000 });
  });
});

describe("Session model", () => {
  it("has a unique tokenHash index and a TTL index on expiresAt", async () => {
    const indexes = await SessionModel.collection.indexes();
    const tokenIndex = indexes.find((index) => index.key.tokenHash === 1);
    const ttlIndex = indexes.find((index) => index.key.expiresAt === 1);
    expect(tokenIndex?.unique).toBe(true);
    expect(ttlIndex?.expireAfterSeconds).toBe(0);
  });

  it("requires userId, tokenHash and expiresAt", async () => {
    await expect(SessionModel.create({})).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
  });

  it("rejects a duplicate tokenHash", async () => {
    const userId = new mongoose.Types.ObjectId();
    const expiresAt = new Date(Date.now() + 60_000);
    await SessionModel.create({ userId, tokenHash: "a".repeat(64), expiresAt });
    await expect(SessionModel.create({ userId, tokenHash: "a".repeat(64), expiresAt })).rejects.toMatchObject({
      code: 11000,
    });
  });
});

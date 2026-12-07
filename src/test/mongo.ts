import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

let server: MongoMemoryServer | null = null;

/** Starts an in-memory mongod and connects mongoose to it. Call in beforeAll. */
export async function startTestMongo(): Promise<void> {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
}

/** Deletes all documents from every collection. Call in afterEach for isolation. */
export async function clearTestMongo(): Promise<void> {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

/** Disconnects mongoose and stops the in-memory mongod. Call in afterAll. */
export async function stopTestMongo(): Promise<void> {
  await mongoose.disconnect();
  if (server) {
    await server.stop();
    server = null;
  }
}

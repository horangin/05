import mongoose from "mongoose";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalForMongoose = globalThis as typeof globalThis & {
  mongooseCache?: MongooseCache;
};

// Cached on globalThis so Next.js hot reload reuses one connection.
const cache: MongooseCache = (globalForMongoose.mongooseCache ??= { conn: null, promise: null });

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn;
  // Already connected elsewhere (e.g. the in-memory test server): reuse it.
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) return mongoose;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI 환경변수가 설정되지 않았습니다. .env.example 을 참고해 .env.local 에 MONGODB_URI 를 설정하세요.",
    );
  }

  cache.promise ??= mongoose.connect(uri, { bufferCommands: false });
  try {
    cache.conn = await cache.promise;
  } catch (error) {
    cache.promise = null;
    throw error;
  }
  return cache.conn;
}

// E2E web server: starts an in-memory MongoDB and a local mock GitHub, then builds and runs the app against them.
// The app only ever sees these local values (process.env wins over any .env file), so neither the real database nor
// real GitHub credentials/endpoints configured for development are touched by E2E runs.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";
import { startMockGithub } from "./mock-github.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const nextBin = fileURLToPath(new URL("../node_modules/.bin/next", import.meta.url));
const port = process.env.E2E_PORT ?? "3100";
const mockGithubPort = process.env.E2E_MOCK_GITHUB_PORT ?? "3101";
// Dummy OAuth App credentials shared with the mock only. They are not secrets.
const E2E_CLIENT_ID = "e2e-client-id";
const E2E_CLIENT_SECRET = "e2e-dummy-client-secret";

const LOCAL_ORIGIN = /^http:\/\/127\.0\.0\.1:\d+$/;

const mongo = await MongoMemoryServer.create();
const uri = mongo.getUri("goal-planner-e2e");
if (!uri.startsWith("mongodb://127.0.0.1:")) {
  await mongo.stop();
  throw new Error(`E2E must run against the in-memory MongoDB, got: ${uri}`);
}

let mockGithub;
try {
  mockGithub = await startMockGithub({ port: mockGithubPort, clientId: E2E_CLIENT_ID, clientSecret: E2E_CLIENT_SECRET });
} catch (error) {
  await mongo.stop();
  throw error;
}

const env = {
  ...process.env,
  MONGODB_URI: uri,
  GITHUB_CLIENT_ID: E2E_CLIENT_ID,
  GITHUB_CLIENT_SECRET: E2E_CLIENT_SECRET,
  GITHUB_OAUTH_BASE_URL: mockGithub.url,
  GITHUB_API_BASE_URL: mockGithub.url,
  // Must be exactly the origin the browser uses (playwright.config.ts baseURL), or redirect_uri/cookies would not match.
  APP_BASE_URL: `http://127.0.0.1:${port}`,
  NEXT_TELEMETRY_DISABLED: "1",
};

// Same kind of guard as for MongoDB: never let the app reach github.com or redirect to a non-local origin in E2E.
for (const name of ["GITHUB_OAUTH_BASE_URL", "GITHUB_API_BASE_URL", "APP_BASE_URL"]) {
  if (!LOCAL_ORIGIN.test(env[name])) {
    await mockGithub.close();
    await mongo.stop();
    throw new Error(`E2E must use local endpoints only, got ${name}=${env[name]}`);
  }
}

let child = null;

async function shutdown(code) {
  if (child && child.exitCode === null) child.kill("SIGTERM");
  await mockGithub.close();
  await mongo.stop();
  process.exit(code);
}
process.on("SIGTERM", () => void shutdown(0));
process.on("SIGINT", () => void shutdown(0));

function run(args) {
  return new Promise((resolve) => {
    child = spawn(nextBin, args, { cwd: root, env, stdio: "inherit" });
    child.on("exit", (code) => resolve(code ?? 1));
  });
}

if (process.env.E2E_SKIP_BUILD !== "1") {
  const buildCode = await run(["build"]);
  if (buildCode !== 0) await shutdown(buildCode);
}
const startCode = await run(["start", "-p", port]);
await shutdown(startCode);

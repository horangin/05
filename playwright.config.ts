import { defineConfig, devices } from "@playwright/test";

const port = process.env.E2E_PORT ?? "3100";
const baseURL = `http://127.0.0.1:${port}`;
// Mock GitHub started by e2e/server.mjs; tests read the same variable (e2e/helpers.ts) to pick the next login user.
const mockGithubPort = process.env.E2E_MOCK_GITHUB_PORT ?? "3101";
process.env.E2E_MOCK_GITHUB_PORT = mockGithubPort;

export default defineConfig({
  testDir: "./e2e",
  // One shared in-memory DB: run serially so tests never see each other's half-finished data.
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Starts mongodb-memory-server and the mock GitHub, then `next build` + `next start` pointed at both.
    command: "node e2e/server.mjs",
    url: `${baseURL}/api/goals`,
    env: { E2E_PORT: port, E2E_MOCK_GITHUB_PORT: mockGithubPort },
    // Never attach to an already running server: it could be connected to the real database.
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "pipe",
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
  },
});

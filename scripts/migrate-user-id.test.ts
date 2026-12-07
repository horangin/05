import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import mongoose, { Types } from "mongoose";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GoalModel } from "@/models/Goal";
import { TaskModel } from "@/models/Task";
import { UserModel } from "@/models/User";
import { WeeklyPlanModel } from "@/models/WeeklyPlan";
import { clearTestMongo, startTestMongo, stopTestMongo } from "@/test/mongo";
import { LOGIN_FIRST_HINT } from "./lib/assign-user-id.mts";

/** Integration test: runs the real CLI with plain Node against the in-memory MongoDB (never the .env.local DB). */
const CLI = fileURLToPath(new URL("./migrate-user-id.mts", import.meta.url));

let uri = "";
let hostPort = "";
let workDir = "";

beforeAll(async () => {
  await startTestMongo();
  hostPort = `${mongoose.connection.host}:${mongoose.connection.port}`;
  uri = `mongodb://${hostPort}/${mongoose.connection.name}`;
  // Empty cwd for the child, so the CLI can never pick up the project's real .env.local.
  workDir = mkdtempSync(join(tmpdir(), "migrate-user-id-"));
});
afterEach(clearTestMongo);
afterAll(async () => {
  rmSync(workDir, { recursive: true, force: true });
  await stopTestMongo();
});

interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

function runCli(args: string[], env: Record<string, string | undefined> = { MONGODB_URI: uri }, cwd = workDir) {
  const childEnv: NodeJS.ProcessEnv = { ...process.env, MONGODB_URI: undefined, ...env };
  return new Promise<CliResult>((resolve) => {
    execFile(process.execPath, [CLI, ...args], { cwd, env: childEnv, timeout: 60_000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, stdout, stderr });
    });
  });
}

async function seed() {
  await UserModel.create({ githubId: 77, username: "Mig-User" });
  const goal = new Types.ObjectId();
  const plan = new Types.ObjectId();
  await GoalModel.collection.insertOne({ _id: goal, title: "레거시 목표", year: 2026 });
  await WeeklyPlanModel.collection.insertOne({ _id: plan, goalId: goal, title: "레거시 주간", startDate: "2026-01-05", endDate: "2026-01-11" });
  await TaskModel.collection.insertMany([
    { weeklyPlanId: plan, title: "할 일 1", dueDate: "2026-01-06", status: "todo" },
    { weeklyPlanId: plan, title: "할 일 2", dueDate: "2026-01-07", status: "done" },
  ]);
}

async function legacyCount() {
  const missing = { userId: null };
  return (
    (await GoalModel.collection.countDocuments(missing)) +
    (await WeeklyPlanModel.collection.countDocuments(missing)) +
    (await TaskModel.collection.countDocuments(missing))
  );
}

describe("migrate-user-id CLI", () => {
  it("migrates, prints per-collection counts and the integrity check, and a second run changes 0", async () => {
    await seed();

    const first = await runCli(["mig-user"]);
    expect(first.stderr).toBe("");
    expect(first.code).toBe(0);
    expect(first.stdout).toContain(`DB: mongodb://${hostPort}`);
    expect(first.stdout).toContain("대상 사용자: Mig-User (githubId 77");
    expect(first.stdout).toContain("Goal: 1건 변경");
    expect(first.stdout).toContain("WeeklyPlan: 1건 변경");
    expect(first.stdout).toContain("Task: 2건 변경");
    expect(first.stdout).toContain("WeeklyPlan.userId ≠ 상위 Goal.userId: 0건");
    expect(first.stdout).toContain("Task.userId ≠ 상위 WeeklyPlan.userId: 0건");
    expect(first.stdout).toContain("마이그레이션 완료.");
    expect(await legacyCount()).toBe(0);

    const second = await runCli(["mig-user"]);
    expect(second.code).toBe(0);
    expect(second.stdout).toMatch(/Goal: 0건 변경[\s\S]*WeeklyPlan: 0건 변경[\s\S]*Task: 0건 변경/);
  });

  it("--dry-run reports counts and writes nothing", async () => {
    await seed();

    const result = await runCli(["Mig-User", "--dry-run"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("dry run");
    expect(result.stdout).toContain("Goal: userId 없음 1건");
    expect(result.stdout).toContain("Task: userId 없음 2건");
    expect(result.stdout).toContain("아무것도 쓰지 않았습니다");
    expect(await legacyCount()).toBe(4);
  });

  it("warns about legacy data under another user's parent without changing it", async () => {
    await seed();
    const other = new Types.ObjectId();
    const goal = new Types.ObjectId();
    await GoalModel.collection.insertOne({ _id: goal, title: "남의 목표", year: 2026, userId: other });
    await WeeklyPlanModel.collection.insertOne({ goalId: goal, title: "레거시 주간 2", startDate: "2026-02-02", endDate: "2026-02-08" });

    const result = await runCli(["mig-user"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("WeeklyPlan.userId ≠ 상위 Goal.userId: 1건");
    expect(result.stderr).toContain("경고");
    expect((await GoalModel.collection.findOne({ _id: goal }))?.userId).toEqual(other);
  });

  it("exits 1 with the log-in-first hint and changes nothing when the user does not exist", async () => {
    await seed();

    const result = await runCli(["someone-else"]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(LOGIN_FIRST_HINT);
    expect(await legacyCount()).toBe(4);
  });

  it("exits 1 with usage on bad arguments", async () => {
    for (const args of [[], ["a", "b"], ["a", "--force"]]) {
      const result = await runCli(args);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("사용법: npm run migrate:user-id -- <github-username> [--dry-run]");
    }
  });

  it("never prints credentials from MONGODB_URI, even when the connection fails", async () => {
    const secretUri = `mongodb://leakuser:Sup3rS3cret@${hostPort}/goal-planner?authSource=admin&serverSelectionTimeoutMS=3000`;

    const result = await runCli(["mig-user"], { MONGODB_URI: secretUri });
    expect(result.code).toBe(1);
    const output = result.stdout + result.stderr;
    expect(output).toContain("마이그레이션 실패");
    expect(output).toContain(`mongodb://${hostPort}`);
    expect(output).not.toMatch(/leakuser|Sup3rS3cret/);
  });

  it("falls back to MONGODB_URI from .env.local in the working directory without printing it", async () => {
    await seed();
    const dir = mkdtempSync(join(tmpdir(), "migrate-user-id-env-"));
    try {
      writeFileSync(join(dir, ".env.local"), `# local\nOTHER_SECRET=dont-print-me\nMONGODB_URI="${uri}"\n`);
      const ok = await runCli(["mig-user", "--dry-run"], {}, dir);
      expect(ok.code).toBe(0);
      expect(ok.stdout).toContain("Task: userId 없음 2건");
      expect(ok.stdout + ok.stderr).not.toContain("dont-print-me");

      writeFileSync(join(dir, ".env.local"), `MONGODB_URI=mongodb://envuser:EnvS3cret@${hostPort}/x?authSource=admin\n`);
      const failed = await runCli(["mig-user"], {}, dir);
      expect(failed.code).toBe(1);
      expect(failed.stdout + failed.stderr).not.toMatch(/envuser|EnvS3cret/);

      rmSync(join(dir, ".env.local"));
      const missing = await runCli(["mig-user"], {}, dir);
      expect(missing.code).toBe(1);
      expect(missing.stderr).toContain("MONGODB_URI 가 환경변수에도 .env.local 에도 없습니다");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

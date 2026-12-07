/**
 * npm run migrate:user-id -- <github-username> [--dry-run]
 *
 * Thin CLI around scripts/lib/assign-user-id.mts (AUTH-003). Runs with plain Node (built-in TypeScript type stripping,
 * no extra dependencies). MONGODB_URI comes from the environment, else from .env.local in the current directory (the
 * project root under `npm run`). Secrets are never printed: only the masked host of the URI is shown.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import mongoose from "mongoose";
import {
  MigrationError,
  OWNED_COLLECTIONS,
  assignUserId,
  maskMongoUri,
  redactUri,
  verifyOwnerIntegrity,
  type IntegrityReport,
  type OwnedCollection,
} from "./lib/assign-user-id.mts";

const USAGE = "사용법: npm run migrate:user-id -- <github-username> [--dry-run]";

const LABELS: Record<OwnedCollection, string> = { goals: "Goal", weeklyPlans: "WeeklyPlan", tasks: "Task" };

function parseArgs(argv: string[]): { username: string; dryRun: boolean } {
  const flags = argv.filter((arg) => arg.startsWith("-"));
  const positional = argv.filter((arg) => !arg.startsWith("-"));
  const unknown = flags.filter((flag) => flag !== "--dry-run");
  if (unknown.length > 0) throw new MigrationError(`알 수 없는 옵션: ${unknown.join(" ")}\n${USAGE}`);
  if (positional.length !== 1) throw new MigrationError(USAGE);
  return { username: positional[0], dryRun: flags.includes("--dry-run") };
}

function resolveMongoUri(): string {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  const file = join(process.cwd(), ".env.local");
  const uri = existsSync(file) ? parseEnv(readFileSync(file, "utf8")).MONGODB_URI : undefined;
  if (!uri) throw new MigrationError("MONGODB_URI 가 환경변수에도 .env.local 에도 없습니다. README 의 MONGODB_URI 설정을 참고하세요.");
  return uri;
}

function printIntegrity(report: IntegrityReport): void {
  const lines: [string, IntegrityReport[keyof IntegrityReport]][] = [
    ["WeeklyPlan.userId ≠ 상위 Goal.userId", report.weeklyPlanGoal],
    ["Task.userId ≠ 상위 WeeklyPlan.userId", report.taskWeeklyPlan],
  ];
  for (const [label, link] of lines) {
    console.log(`  ${label}: ${link.mismatched}건${link.orphaned ? ` (상위 문서 없음 ${link.orphaned}건)` : ""}`);
    if (link.mismatched > 0) {
      console.warn(`  경고: 소유자가 다른 상위 문서를 가리키는 문서가 있습니다(변경하지 않음). 예: ${link.mismatchedSample.join(", ")}`);
    }
  }
}

async function main(): Promise<number> {
  let uri: string | undefined;
  try {
    const args = parseArgs(process.argv.slice(2));
    uri = resolveMongoUri();
    console.log(`DB: ${maskMongoUri(uri)}${args.dryRun ? " (dry run: 쓰지 않고 건수만 셉니다)" : ""}`);
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });

    const result = await assignUserId(mongoose.connection, args);
    console.log(`대상 사용자: ${result.user.username} (githubId ${result.user.githubId}, id ${String(result.user.id)})`);
    for (const key of OWNED_COLLECTIONS) {
      const { matched, modified } = result.counts[key];
      console.log(
        args.dryRun ? `  ${LABELS[key]}: userId 없음 ${matched}건 (변경 예정)` : `  ${LABELS[key]}: ${modified}건 변경 (대상 ${matched}건)`,
      );
    }

    console.log(args.dryRun ? "무결성 점검 (실행 후 예상):" : "무결성 점검:");
    const report = await verifyOwnerIntegrity(mongoose.connection, args.dryRun ? { assumeLegacyOwner: result.user.id } : {});
    printIntegrity(report);
    console.log(args.dryRun ? "dry run 완료: 아무것도 쓰지 않았습니다." : "마이그레이션 완료.");
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`마이그레이션 실패: ${uri ? redactUri(message, uri) : message}`);
    return 1;
  } finally {
    await mongoose.disconnect();
  }
}

process.exitCode = await main();

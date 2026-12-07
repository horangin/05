import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Static guard for the owner scope: application code must go through the scoped Mongoose models. The escape hatch
 * and raw-driver / cross-collection paths would bypass the userScope plugin, so they are only allowed in tests,
 * test helpers, and scripts/ outside src/ is held to the same rules except for exactly one named migration file.
 */
const SRC = fileURLToPath(new URL("../..", import.meta.url));
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/**
 * The only non-test file allowed to bypass the owner scope (AUTH-003 legacy userId migration, raw driver access).
 * Paths are relative to the project root. Must stay a single entry; eslint.config.mjs names the same file.
 */
const MIGRATION_BYPASS_FILES = [join("scripts", "lib", "assign-user-id.mts")];

function sourceFiles(dir: string, pattern = /\.(ts|tsx)$/): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === ".omc" ? [] : sourceFiles(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

function isTestCode(path: string): boolean {
  return (
    /\.test\.tsx?$/.test(path) ||
    path.startsWith(`test${sep}`) ||
    path.startsWith(["app", "api", "__tests__", ""].join(sep))
  );
}

const appFiles = sourceFiles(SRC)
  .map((file) => relative(SRC, file))
  .filter((file) => !isTestCode(file));

const read = (file: string) => readFileSync(join(SRC, file), "utf8");

/** Non-test files under scripts/, relative to the project root. */
const scriptFiles = sourceFiles(join(ROOT, "scripts"), /\.(ts|mts|cts|js|mjs|cjs)$/)
  .map((file) => relative(ROOT, file))
  .filter((file) => !/\.test\.[cm]?[jt]s$/.test(file));

const readRoot = (file: string) => readFileSync(join(ROOT, file), "utf8");

describe("owner scope static guard", () => {
  it("scans the application sources", () => {
    expect(appFiles).toEqual(expect.arrayContaining([join("lib", "api.ts"), join("lib", "server", "tasks.ts")]));
  });

  it("withoutUserScope is only defined in src/lib/auth/context.ts and never used by application code", () => {
    const offenders = appFiles.filter(
      (file) => file !== join("lib", "auth", "context.ts") && read(file).includes("withoutUserScope"),
    );
    expect(offenders).toEqual([]);
  });

  const BYPASSES: [string, RegExp][] = [
    ["raw collection access (Model.collection / connection.collection)", /\.collection\b|\.collections\b/],
    ["raw database / client access", /connection\.db\b|\.getClient\(|\.useDb\(|from ["']mongodb["']/],
    ["change streams", /\.watch\(/],
    ["hydrate (builds documents outside a query)", /\.hydrate\(/],
    ["bulkWrite / bulkSave", /\.bulkWrite\(|\.bulkSave\(/],
    ["cross-collection aggregate stages", /\$(lookup|unionWith|graphLookup|out|merge)\b/],
  ];

  it.each(BYPASSES)("application code does not use %s", (_name, pattern) => {
    // userScope.ts names the forbidden stages/operations in order to reject them.
    const offenders = appFiles.filter((file) => file !== join("models", "userScope.ts") && pattern.test(read(file)));
    expect(offenders).toEqual([]);
  });

  it("the scope bypass exception list names exactly one migration file, which exists and really bypasses", () => {
    expect(MIGRATION_BYPASS_FILES).toEqual([join("scripts", "lib", "assign-user-id.mts")]);
    expect(scriptFiles).toEqual(expect.arrayContaining(MIGRATION_BYPASS_FILES));
    // A stale exception (file no longer touching the driver) must be removed rather than kept as an open door.
    expect(readRoot(MIGRATION_BYPASS_FILES[0])).toMatch(BYPASSES[0][1]);
    // eslint exempts the same single file and nothing else outside tests.
    const eslintConfig = readRoot("eslint.config.mjs");
    expect(eslintConfig).toContain('const MIGRATION_BYPASS_FILE = "scripts/lib/assign-user-id.mts";');
    expect(eslintConfig.match(/scripts\/[\w/.-]+\.m?[jt]s"/g)).toEqual(['scripts/lib/assign-user-id.mts"']);
  });

  it("scripts other than the named migration file never use withoutUserScope", () => {
    const offenders = scriptFiles.filter(
      (file) => !MIGRATION_BYPASS_FILES.includes(file) && readRoot(file).includes("withoutUserScope"),
    );
    expect(offenders).toEqual([]);
  });

  it.each(BYPASSES)("scripts other than the named migration file do not use %s", (_name, pattern) => {
    expect(scriptFiles).toContain(join("scripts", "migrate-user-id.mts"));
    const offenders = scriptFiles.filter((file) => !MIGRATION_BYPASS_FILES.includes(file) && pattern.test(readRoot(file)));
    expect(offenders).toEqual([]);
  });

  it("every Goal / WeeklyPlan / Task schema applies the userScope plugin", () => {
    for (const model of ["Goal", "WeeklyPlan", "Task"]) {
      const text = read(join("models", `${model}.ts`));
      expect(text).toContain(".plugin(userScopePlugin)");
      expect(text).toContain('userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true }');
    }
  });

  it("every data route handler goes through handle(request, ...)", () => {
    const routes = appFiles.filter(
      (file) => file.startsWith(join("app", "api", "")) && file.endsWith(`${sep}route.ts`) && !file.includes(`${sep}auth${sep}`),
    );
    expect(routes.length).toBeGreaterThanOrEqual(9);
    for (const file of routes) {
      const text = read(file);
      const exported = text.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
      const wrapped = text.match(/return handle\(request, /g) ?? [];
      expect({ file, wrapped: wrapped.length }).toEqual({ file, wrapped: exported.length });
    }
  });
});

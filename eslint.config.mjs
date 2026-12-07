import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const UNSCOPED_MESSAGE =
  "withoutUserScope 는 사용자 격리를 우회합니다. 테스트/테스트 헬퍼/마이그레이션 스크립트에서만 사용하세요 (AUTH-002).";

const DRIVER_MESSAGE =
  "드라이버 컬렉션/DB 직접 접근은 userScope 플러그인을 우회합니다. 허용된 곳은 MIGRATION_BYPASS_FILE 한 파일뿐입니다 (AUTH-003).";

// The single file allowed to bypass the owner scope (AUTH-003 legacy userId migration). Also pinned by
// src/lib/auth/scope-guard.test.ts; do not add more files here.
const MIGRATION_BYPASS_FILE = "scripts/lib/assign-user-id.mts";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Application code must stay inside the per-request user scope (src/lib/auth/context.ts).
    // Scripts (outside src/) are held to the same rule; only MIGRATION_BYPASS_FILE is exempt.
    files: ["src/**/*.{ts,tsx}", "scripts/**/*.{ts,mts,js,mjs}"],
    ignores: ["src/**/*.test.{ts,tsx}", "src/test/**", "src/app/api/__tests__/**", "scripts/**/*.test.ts", MIGRATION_BYPASS_FILE],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "@/lib/auth/context", importNames: ["withoutUserScope"], message: UNSCOPED_MESSAGE },
            { name: "mongodb", message: DRIVER_MESSAGE },
          ],
          patterns: [{ group: ["**/auth/context", "./context"], importNames: ["withoutUserScope"], message: UNSCOPED_MESSAGE }],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[property.name=/^(collection|collections|db|getClient|useDb)$/]",
          message: DRIVER_MESSAGE,
        },
      ],
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", ".omc/**", "test-results/**", "playwright-report/**"]),
]);

import path from "node:path";
import { config as loadEnv } from "dotenv";
import { defineConfig } from "vitest/config";

loadEnv({ quiet: true });

// Integration tests run against a separate database (never the dev DB).
const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  (process.env.DATABASE_URL ?? "").replace(/\/([^/?]+)(\?|$)/, "/learning_notes_test$2");

// Set for the global setup (main process) as well as the test workers.
process.env.DATABASE_URL = testDbUrl;

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/empty.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/e2e/**"],
    globalSetup: ["tests/global-setup.ts"],
    fileParallelism: false,
    env: { DATABASE_URL: testDbUrl, S3_BUCKET: "" },
    testTimeout: 20_000,
  },
});

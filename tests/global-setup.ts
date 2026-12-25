import { execSync } from "node:child_process";

/** Applies migrations to the test database before the suite runs. */
export default function setup() {
  const url = process.env.DATABASE_URL ?? "";
  if (!/learning_notes_test|_test\b/.test(url)) {
    throw new Error(`Refusing to run integration tests against a non-test database: ${url.replace(/:[^:@/]+@/, ":***@")}`);
  }
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
}

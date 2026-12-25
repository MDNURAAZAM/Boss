import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Migrations need a direct/session connection; the app itself may use a
    // transaction pooler (e.g. Supabase port 6543) via DATABASE_URL.
    url: process.env.DIRECT_URL || env("DATABASE_URL"),
  },
});

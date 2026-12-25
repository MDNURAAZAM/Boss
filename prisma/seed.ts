/**
 * Seed script:
 *  1. Creates (or updates) the initial admin from ADMIN_EMAIL / ADMIN_PASSWORD.
 *  2. Ensures the image storage bucket exists.
 *  3. With `--sample`, adds a small example knowledge base (only if empty).
 *
 * Credentials always come from the environment – never from source code.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { CreateBucketCommand, HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { PrismaClient } from "../src/generated/prisma/client";
import { docToPlainText, type JSONContent } from "../src/lib/content";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD must be set to seed the admin account.");
  }
  if (password.length < 12) throw new Error("ADMIN_PASSWORD must be at least 12 characters.");

  const passwordHash = await bcrypt.hash(password, 12);
  await db.user.upsert({
    where: { email },
    create: { email, name: process.env.ADMIN_NAME || "Admin", passwordHash, role: "ADMIN" },
    update: { passwordHash, role: "ADMIN" },
  });
  console.log(`✔ Admin account ready: ${email}`);
}

async function seedBucket() {
  const bucket = process.env.S3_BUCKET;
  if (!bucket) return console.log("• S3_BUCKET not set – images will be stored on local disk.");
  const client = new S3Client({
    region: process.env.S3_REGION || "us-east-1",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
    },
  });
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`✔ Bucket "${bucket}" exists`);
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`✔ Bucket "${bucket}" created`);
  }
}

// ─── Optional sample content ────────────────────────────────────────────────
const p = (text: string): JSONContent => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (level: number, text: string): JSONContent => ({
  type: "heading",
  attrs: { level },
  content: [{ type: "text", text }],
});
const code = (language: string, text: string): JSONContent => ({
  type: "codeBlock",
  attrs: { language },
  content: [{ type: "text", text }],
});
const doc = (...content: JSONContent[]): JSONContent => ({ type: "doc", content });

async function seedSample() {
  if ((await db.folder.count()) > 0) return console.log("• Content exists – skipping sample data.");

  const folder = (name: string, parentId: string | null, position: number) =>
    db.folder.create({ data: { name, parentId, position } });
  const topic = (folderId: string, title: string, position: number, content: JSONContent) =>
    db.topic.create({
      data: { folderId, title, position, content: content as object, plainText: docToPlainText(content) },
    });

  const programming = await folder("Programming", null, 0);
  const js = await folder("JavaScript", programming.id, 0);
  const fundamentals = await folder("Fundamentals", js.id, 0);
  await folder("Advanced Concepts", js.id, 1);
  const python = await folder("Python", programming.id, 1);
  await folder("Basics", python.id, 0);
  await folder("OOP", python.id, 1);
  const cs = await folder("Computer Science", null, 1);
  await folder("Data Structures", cs.id, 0);
  await folder("Algorithms", cs.id, 1);
  const business = await folder("Business", null, 2);
  await folder("Marketing", business.id, 0);
  await folder("Finance", business.id, 1);

  await topic(fundamentals.id, "Variables", 0, doc(
    h(2, "let, const and var"),
    p("Prefer const by default; use let when a binding must be reassigned. Avoid var – it is function-scoped and hoisted."),
    code("javascript", "const name = 'Ada';\nlet count = 0;\ncount += 1;"),
  ));
  await topic(fundamentals.id, "Functions", 1, doc(
    p("Functions are first-class values: they can be passed around, returned and stored."),
    code("javascript", "const add = (a, b) => a + b;\nfunction greet(name) {\n  return `Hello, ${name}!`;\n}"),
  ));
  await topic(fundamentals.id, "Closures", 2, doc(
    p("A closure is a function that remembers the variables of the scope where it was created."),
    code("javascript", "function counter() {\n  let n = 0;\n  return () => ++n;\n}\nconst next = counter();\nnext(); // 1\nnext(); // 2"),
  ));
  await topic(python.id, "List comprehensions", 0, doc(
    p("A concise way to build lists from iterables."),
    code("python", "squares = [n * n for n in range(10) if n % 2 == 0]"),
  ));
  console.log("✔ Sample knowledge base created");
}

async function main() {
  await seedAdmin();
  await seedBucket();
  if (process.argv.includes("--sample")) await seedSample();
}

main()
  .catch((err) => {
    console.error("✖ Seed failed:", err.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

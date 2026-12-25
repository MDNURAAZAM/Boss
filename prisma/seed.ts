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
const ul = (...items: string[]): JSONContent => ({
  type: "bulletList",
  content: items.map((t) => ({ type: "listItem", content: [p(t)] })),
});
const table = (header: string[], ...rows: string[][]): JSONContent => ({
  type: "table",
  content: [
    { type: "tableRow", content: header.map((c) => ({ type: "tableHeader", content: [p(c)] })) },
    ...rows.map((r) => ({ type: "tableRow", content: r.map((c) => ({ type: "tableCell", content: [p(c)] })) })),
  ],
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

  const anatomy = await folder("Anatomy", null, 0);
  const upperLimb = await folder("Upper Limb", anatomy.id, 0);
  await folder("Thorax", anatomy.id, 1);
  await folder("Head & Neck", anatomy.id, 2);
  const physiology = await folder("Physiology", null, 1);
  const cvs = await folder("Cardiovascular System", physiology.id, 0);
  await folder("Respiratory System", physiology.id, 1);
  await folder("Biochemistry", null, 2);
  const pharmacology = await folder("Pharmacology", null, 3);
  await folder("Autonomic Drugs", pharmacology.id, 0);
  await folder("Pathology", null, 4);

  await topic(upperLimb.id, "Brachial plexus", 0, doc(
    h(2, "Overview"),
    p("Network of nerves formed by the ventral rami of C5–T1 that supplies the upper limb."),
    h(3, "Parts (proximal to distal)"),
    ul("Roots (C5–T1)", "Trunks: upper, middle, lower", "Divisions: anterior and posterior", "Cords: lateral, posterior, medial", "Terminal branches"),
    h(3, "Terminal branches"),
    table(
      ["Nerve", "Roots", "Key motor supply"],
      ["Musculocutaneous", "C5–C7", "Flexors of the arm"],
      ["Axillary", "C5–C6", "Deltoid, teres minor"],
      ["Radial", "C5–T1", "Extensors of arm and forearm"],
      ["Median", "C6–T1", "Most forearm flexors, thenar muscles"],
      ["Ulnar", "C8–T1", "Most intrinsic hand muscles"],
    ),
  ));
  await topic(upperLimb.id, "Erb's palsy", 1, doc(
    p("Injury to the upper trunk (C5–C6), classically from excessive lateral neck flexion during birth."),
    ul("Arm adducted and medially rotated", "Forearm extended and pronated", "“Waiter's tip” posture"),
  ));
  await topic(cvs.id, "Cardiac cycle", 0, doc(
    h(2, "Phases"),
    ul("Atrial systole", "Isovolumetric contraction", "Ventricular ejection", "Isovolumetric relaxation", "Ventricular filling"),
    p("S1 marks closure of the AV valves; S2 marks closure of the semilunar valves."),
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

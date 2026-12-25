/**
 * End-to-end HTTP checks against a RUNNING production server.
 *
 *   npm run build && PORT=3100 npm start      (in another terminal)
 *   E2E_BASE_URL=http://localhost:3100 npx tsx tests/e2e/http.e2e.ts
 *
 * Uses the DATABASE_URL from .env (same DB as the server). Creates a temporary
 * reader account + test folder and removes them afterwards.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const READER = { email: "e2e-reader@example.test", password: "e2e-reader-password-123" };

let passed = 0;
const results: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    results.push(`  ✔ ${name}`);
  } catch (err) {
    results.push(`  ✖ ${name}\n      ${(err as Error).message.split("\n").join("\n      ")}`);
    process.exitCode = 1;
  }
}

class Client {
  cookies = new Map<string, string>();
  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await fetch(BASE + path, { ...init, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    return res;
  }
  async login(email: string, password: string) {
    const csrf = await (await this.fetch("/api/auth/csrf")).json();
    return this.fetch("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ email, password, csrfToken: csrf.csrfToken, callbackUrl: BASE + "/" }),
    });
  }
  get signedIn() {
    return [...this.cookies.keys()].some((k) => k.includes("session-token"));
  }
  /** Invokes a server action directly over HTTP, bypassing the UI entirely. */
  async action(page: string, id: string, args: unknown[]) {
    const res = await this.fetch(page, {
      method: "POST",
      headers: { "next-action": id, "content-type": "text/plain;charset=UTF-8", accept: "text/x-component" },
      body: JSON.stringify(args),
    });
    return { status: res.status, text: await res.text() };
  }
}

const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")).node as Record<
  string,
  { exportedName: string }
>;
const actionId = (name: string) => {
  const entry = Object.entries(manifest).find(([, v]) => v.exportedName === name);
  if (!entry) throw new Error(`action ${name} not found in manifest`);
  return entry[0];
};

async function main() {
  const anon = new Client();
  const admin = new Client();
  const reader = new Client();

  await db.user.deleteMany({ where: { email: READER.email } });
  const readerUser = await db.user.create({
    data: { email: READER.email, passwordHash: await bcrypt.hash(READER.password, 12), role: "USER" },
  });
  const folder = await db.folder.create({ data: { name: "E2E Test Folder", position: 9999 } });
  const topic = await db.topic.create({ data: { folderId: folder.id, title: "E2E topic", plainText: "e2e unique zebracorn text" } });

  try {
    // ── Anonymous ────────────────────────────────────────────────────────
    console.log("Anonymous visitor");
    await check("pages redirect to /login", async () => {
      for (const p of ["/", `/folders/${folder.id}`, "/admin/users"]) {
        const res = await anon.fetch(p);
        assert.equal(res.status, 307, p);
        assert.match(res.headers.get("location") ?? "", /\/login/);
      }
    });
    await check("APIs return 401", async () => {
      assert.equal((await anon.fetch("/api/search?q=test")).status, 401);
      assert.equal((await anon.fetch("/api/images/cm0abcdefghijklmnopqrstuv")).status, 401);
      assert.equal((await anon.fetch("/api/images", { method: "POST", body: new FormData() })).status, 401);
    });
    await check("login page, manifest, service worker and offline page are public", async () => {
      assert.equal((await anon.fetch("/login")).status, 200);
      const manifestRes = await anon.fetch("/manifest.webmanifest");
      assert.equal(manifestRes.status, 200);
      const m = await manifestRes.json();
      assert.equal(m.display, "standalone");
      assert.ok(m.icons.some((i: { purpose: string }) => i.purpose === "maskable"));
      const sw = await anon.fetch("/sw.js");
      assert.equal(sw.status, 200);
      assert.match(sw.headers.get("cache-control") ?? "", /no-cache/);
      assert.equal((await anon.fetch("/offline")).status, 200);
      assert.equal((await anon.fetch("/icons/icon-512.png")).status, 200);
    });
    await check("security headers are set", async () => {
      const res = await anon.fetch("/login");
      assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
      assert.match(res.headers.get("content-security-policy") ?? "", /object-src 'none'/);
      assert.equal(res.headers.get("x-frame-options"), "DENY");
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("x-powered-by"), null);
    });
    await check("wrong password is rejected", async () => {
      const c = new Client();
      const res = await c.login(process.env.ADMIN_EMAIL!, "definitely-wrong-password");
      assert.match(res.headers.get("location") ?? "", /error=CredentialsSignin/);
      assert.equal(c.signedIn, false);
    });
    await check("login is rate-limited per account", async () => {
      const c = new Client();
      let last: Response | undefined;
      for (let i = 0; i < 6; i++) last = await c.login("nobody-ratelimit@example.test", "wrong-password-x");
      assert.match(last!.headers.get("location") ?? "", /code=rate_limited/);
    });

    // ── Admin ────────────────────────────────────────────────────────────
    console.log("Admin");
    await check("admin can sign in", async () => {
      await admin.login(process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!);
      assert.ok(admin.signedIn, "no session cookie");
      const cookie = (await fetch(BASE + "/api/auth/session", { headers: { cookie: [...admin.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } }));
      const s = await cookie.json();
      assert.equal(s.user.role, "ADMIN");
    });
    await check("admin sees dashboard, folder page and users page", async () => {
      const home = await admin.fetch("/");
      assert.equal(home.status, 200);
      assert.match(await home.text(), /id="folders-heading"/);
      const page = await admin.fetch(`/folders/${folder.id}`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /E2E topic/);
      assert.equal((await admin.fetch("/admin/users")).status, 200);
      assert.equal((await admin.fetch("/folders/doesnotexist")).status, 404);
    });

    let imageId = "";
    await check("admin can upload an image (re-encoded to WebP) and view it", async () => {
      const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#4f46e5" } }).png().toBuffer();
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "diagram.png");
      form.append("topicId", topic.id);
      const res = await admin.fetch("/api/images", { method: "POST", body: form });
      const body = await res.json();
      assert.equal(res.status, 201, JSON.stringify(body));
      assert.equal(body.image.width, 64);
      imageId = body.image.id;
      const img = await admin.fetch(body.image.url);
      assert.equal(img.status, 200);
      assert.equal(img.headers.get("content-type"), "image/webp");
      assert.match(img.headers.get("cache-control") ?? "", /private/);
      const bytes = Buffer.from(await img.arrayBuffer());
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
      const row = await db.image.findUniqueOrThrow({ where: { id: imageId } });
      assert.match(row.storageKey, new RegExp(`^topics/${topic.id}/[0-9a-f-]+\\.webp$`));
    });
    await check("uploads with fake image types are rejected", async () => {
      const form = new FormData();
      form.append("file", new Blob(['<svg onload="alert(1)"></svg>'], { type: "image/png" }), "evil.png");
      form.append("topicId", topic.id);
      assert.equal((await admin.fetch("/api/images", { method: "POST", body: form })).status, 415);
      const html = new FormData();
      html.append("file", new Blob(["<html><script>alert(1)</script>"], { type: "image/jpeg" }), "x.jpg");
      html.append("topicId", topic.id);
      assert.equal((await admin.fetch("/api/images", { method: "POST", body: html })).status, 415);
    });
    await check("admin can call write actions over HTTP", async () => {
      const res = await admin.action(`/folders/${folder.id}`, actionId("renameFolder"), [{ id: folder.id, name: "E2E Renamed" }]);
      assert.equal(res.status, 200);
      assert.match(res.text, /"ok":true/);
      assert.equal((await db.folder.findUniqueOrThrow({ where: { id: folder.id } })).name, "E2E Renamed");
    });
    await check("search returns matches with folder path", async () => {
      const res = await admin.fetch("/api/search?q=zebracorn");
      const { results } = await res.json();
      assert.equal(results[0]?.title, "E2E topic");
      assert.deepEqual(results[0]?.path, ["E2E Renamed"]);
      assert.match(results[0]?.snippet, /zebracorn/);
    });

    // ── Reader (read-only) ───────────────────────────────────────────────
    console.log("Regular user (read-only)");
    await check("reader can sign in, browse, search and view images", async () => {
      await reader.login(READER.email, READER.password);
      assert.ok(reader.signedIn);
      assert.equal((await reader.fetch("/")).status, 200);
      const page = await reader.fetch(`/folders/${folder.id}`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /E2E topic/);
      const { results } = await (await reader.fetch("/api/search?q=zebracorn")).json();
      assert.equal(results.length, 1);
      assert.equal((await reader.fetch(`/api/images/${imageId}`)).status, 200);
    });
    await check("reader is kept out of admin pages", async () => {
      const res = await reader.fetch("/admin/users");
      assert.equal(res.status, 307);
      assert.equal(new URL(res.headers.get("location")!, BASE).pathname, "/");
    });
    await check("reader cannot upload images (403)", async () => {
      const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#000" } }).png().toBuffer();
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(png)], { type: "image/png" }), "x.png");
      form.append("topicId", topic.id);
      assert.equal((await reader.fetch("/api/images", { method: "POST", body: form })).status, 403);
    });
    await check("reader cannot invoke ANY write server action directly (bypassing the UI)", async () => {
      const page = `/folders/${folder.id}`;
      const calls: [string, unknown][] = [
        ["createFolder", { name: "hacked", parentId: null }],
        ["renameFolder", { id: folder.id, name: "hacked" }],
        ["moveFolder", { id: folder.id, parentId: null, index: 0 }],
        ["deleteFolder", { id: folder.id }],
        ["createTopic", { folderId: folder.id, title: "hacked" }],
        ["updateTopic", { id: topic.id, expectedVersion: 1, title: "hacked" }],
        ["reorderTopics", { folderId: folder.id, orderedIds: [topic.id] }],
        ["moveTopic", { id: topic.id, folderId: folder.id }],
        ["deleteTopic", { id: topic.id }],
        ["deleteImage", { id: imageId }],
        ["getTopicForEdit", topic.id],
      ];
      for (const [name, arg] of calls) {
        const res = await reader.action(page, actionId(name), [arg]);
        assert.match(res.text, /"code":"FORBIDDEN"/, `${name} was not forbidden: ${res.text.slice(0, 200)}`);
      }
      // Database untouched
      const f = await db.folder.findUniqueOrThrow({ where: { id: folder.id } });
      assert.equal(f.name, "E2E Renamed");
      const t = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      assert.equal(t.title, "E2E topic");
      assert.equal(t.version, 1);
      assert.equal(await db.image.count({ where: { id: imageId } }), 1);
      assert.equal(await db.folder.count({ where: { name: "hacked" } }), 0);
    });
    await check("demoting a signed-in admin takes effect immediately", async () => {
      // Promote the reader, sign in again (JWT says ADMIN), then demote in the DB.
      await db.user.update({ where: { id: readerUser.id }, data: { role: "ADMIN" } });
      const promoted = new Client();
      await promoted.login(READER.email, READER.password);
      await db.user.update({ where: { id: readerUser.id }, data: { role: "USER" } });
      const res = await promoted.action(`/folders/${folder.id}`, actionId("createTopic"), [{ folderId: folder.id, title: "should fail" }]);
      assert.match(res.text, /"code":"FORBIDDEN"/);
    });
    await check("admin can delete the uploaded image", async () => {
      const res = await admin.action(`/folders/${folder.id}`, actionId("deleteImage"), [{ id: imageId }]);
      assert.match(res.text, /"ok":true/);
      assert.equal(await db.image.count({ where: { id: imageId } }), 0);
      assert.equal((await admin.fetch(`/api/images/${imageId}`)).status, 404);
    });
  } finally {
    // Safety net: never cascade-delete folders the test did not create.
    const rescued = await db.folder.updateMany({ where: { parentId: folder.id }, data: { parentId: null } });
    if (rescued.count) console.warn(`⚠ moved ${rescued.count} pre-existing folder(s) out of the test folder before cleanup`);
    await db.folder.deleteMany({ where: { id: folder.id } });
    await db.user.deleteMany({ where: { email: READER.email } });
    await db.$disconnect();
  }

  console.log(results.join("\n"));
  console.log(`\n${passed}/${results.length} end-to-end checks passed`);
}

main();

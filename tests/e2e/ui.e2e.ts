/**
 * Browser-level smoke test (headless Chromium) against a RUNNING server.
 *   E2E_BASE_URL=http://localhost:3100 npx tsx tests/e2e/ui.e2e.ts [screenshotDir]
 */
import "dotenv/config";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import sharp from "sharp";
import { chromium, type Page } from "playwright";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";
const SHOTS = process.argv[2] ?? path.join(process.cwd(), ".e2e-screenshots");
mkdirSync(SHOTS, { recursive: true });
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const READER = { email: "e2e-ui-reader@example.test", password: "e2e-ui-reader-password-1" };

const results: string[] = [];
let failed = 0;
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push(`  ✔ ${name}`);
  } catch (err) {
    failed++;
    results.push(`  ✖ ${name}\n      ${(err as Error).message.split("\n").slice(0, 4).join("\n      ")}`);
  }
}

async function login(page: Page, email: string, password: string) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(`${BASE}/`);
}

async function main() {
  await db.user.deleteMany({ where: { email: READER.email } });
  await db.user.create({ data: { email: READER.email, passwordHash: await bcrypt.hash(READER.password, 12), role: "USER" } });
  const folder = await db.folder.create({ data: { name: "UI Test Folder", position: 9999 } });
  // Never opened online by the reader: proves the whole knowledge base is saved for offline reading.
  const offlineFolder = await db.folder.create({ data: { name: "UI Offline Folder", position: 10000 } });
  await db.topic.create({
    data: {
      folderId: offlineFolder.id,
      title: "UI Offline topic",
      plainText: "Readable without a connection",
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Readable without a connection" }] }] },
    },
  });
  const topic = await db.topic.create({
    data: {
      folderId: folder.id,
      title: "UI Closures",
      plainText: "function counter",
      content: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Intro paragraph." }] },
          { type: "codeBlock", attrs: { language: "javascript" }, content: [{ type: "text", text: "function counter() {\n  let n = 0;\n  return () => ++n;\n}" }] },
        ],
      },
    },
  });

  const browser = await chromium.launch();
  const errors: string[] = [];
  const watch = (p: Page) => {
    p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    p.on("console", (m) => {
      if (m.type() === "error" && !/Failed to load resource|401|favicon/.test(m.text())) errors.push(`console: ${m.text()}`);
    });
  };

  try {
    // ── Admin ────────────────────────────────────────────────────────────
    const adminCtx = await browser.newContext({ viewport: { width: 1360, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
    const admin = await adminCtx.newPage();
    watch(admin);

    await step("admin logs in and sees the dashboard", async () => {
      await login(admin, process.env.ADMIN_EMAIL!, process.env.ADMIN_PASSWORD!);
      await admin.getByRole("heading", { name: /Welcome back|Your learning notes/ }).waitFor();
      await admin.getByRole("tree", { name: "Folders" }).waitFor();
      await admin.screenshot({ path: path.join(SHOTS, "1-dashboard.png") });
    });

    await step("sidebar tree navigates to a folder with breadcrumbs", async () => {
      await admin.getByRole("tree").getByRole("link", { name: "UI Test Folder" }).click();
      await admin.waitForURL(new RegExp(`/folders/${folder.id}`));
      await admin.getByRole("navigation", { name: "Breadcrumb" }).getByText("UI Test Folder").waitFor();
    });

    await step("expanding a topic opens it read-only; the toolbar appears only after clicking Edit", async () => {
      await admin.getByRole("button", { name: /^UI Closures/ }).click();
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      await editor.waitFor();
      assert.equal(await editor.getAttribute("contenteditable"), "false", "editor should start read-only");
      assert.equal(await admin.getByRole("toolbar", { name: "Formatting" }).count(), 0, "toolbar visible before Edit");
      // Existing code blocks still render highlighted.
      const keywordSpans = await admin.locator(".note-content pre .hljs-keyword").count();
      assert.ok(keywordSpans >= 2, `expected highlighted keywords, got ${keywordSpans}`);

      await admin.getByRole("button", { name: "Edit UI Closures" }).click();
      await admin.getByRole("toolbar", { name: "Formatting" }).waitFor();
      assert.equal(await editor.getAttribute("contenteditable"), "true");
      assert.equal(await admin.getByRole("button", { name: "Code block" }).count(), 0, "code tools should be gone");
    });

    await step("typing auto-saves: Saving… then Saved after the DB confirms", async () => {
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      await editor.locator("p").first().click();
      await admin.keyboard.press("End");
      await admin.keyboard.type(" Autosaved sentence from the browser.");
      await admin.getByRole("status").filter({ hasText: /Saving/ }).first().waitFor({ timeout: 3000 });
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      assert.match(row.plainText, /Autosaved sentence from the browser\./);
      assert.equal(row.version, 2);
    });

    await step("toolbar formatting (bold, heading) persists", async () => {
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      await editor.locator("p").first().click();
      await admin.keyboard.press("End");
      await admin.keyboard.press("Enter");
      await admin.getByRole("button", { name: "Heading 2" }).click();
      await admin.keyboard.type("Key ideas");
      await admin.keyboard.press("Enter");
      await admin.getByRole("button", { name: "Bold (Ctrl+B)" }).click();
      await admin.keyboard.type("bold words");
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
      await admin.waitForTimeout(1500);
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      // jsonb does not preserve key order, so inspect the parsed structure.
      const blocks = (row.content as { content: { type: string; attrs?: { level?: number }; content?: { text?: string; marks?: { type: string }[] }[] }[] }).content;
      assert.ok(blocks.some((b) => b.type === "heading" && b.attrs?.level === 2 && b.content?.[0]?.text === "Key ideas"), "heading not saved");
      assert.ok(
        blocks.some((b) => b.content?.some((t) => t.text === "bold words" && t.marks?.some((m) => m.type === "bold"))),
        "bold text not saved",
      );
      await admin.screenshot({ path: path.join(SHOTS, "2-admin-editor.png"), fullPage: true });
    });

    await step("toolbar applies font, size, colour and highlight (saved and rendered)", async () => {
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      await admin.getByRole("button", { name: "Bold (Ctrl+B)" }).click(); // turn bold off again
      await admin.keyboard.press("Enter");
      await admin.keyboard.type("styled words");
      for (let i = 0; i < "styled words".length; i++) await admin.keyboard.press("Shift+ArrowLeft");
      await admin.getByRole("button", { name: "Font", exact: true }).click();
      await admin.getByRole("option", { name: "Lora (serif)" }).click();
      await admin.getByRole("button", { name: "Font size", exact: true }).click();
      await admin.getByRole("option", { name: "24", exact: true }).click();
      await admin.getByRole("button", { name: "Font color menu" }).click();
      await admin.getByRole("button", { name: "Font color: Red", exact: true }).click();
      await admin.getByRole("button", { name: "Highlight menu" }).click();
      await admin.getByRole("button", { name: "Highlight: Green", exact: true }).click();
      const styled = editor.locator("mark span", { hasText: "styled words" }).or(editor.locator("span mark", { hasText: "styled words" }));
      await styled.first().waitFor();
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
      await admin.waitForTimeout(1500);
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      const texts = (row.content as { content: { content?: { text?: string; marks?: { type: string; attrs?: Record<string, string> }[] }[] }[] }).content.flatMap((b) => b.content ?? []);
      const marks = texts.find((t) => t.text === "styled words")?.marks ?? [];
      assert.deepEqual(marks.find((m) => m.type === "textStyle")?.attrs, { color: "#dc2626", fontFamily: "Lora, serif", fontSize: "24px" }, JSON.stringify(marks));
      assert.equal(marks.find((m) => m.type === "highlight")?.attrs?.color, "#bbf7d0");
      const family = await editor.getByText("styled words").evaluate((el) => getComputedStyle(el).fontFamily);
      assert.match(family, /Lora/);
    });

    await step("uploading an image inserts it into the note and auto-saves", async () => {
      const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#4a8" } }).png().toBuffer();
      await admin.getByLabel("Add images or diagrams").click();
      await admin.locator('input[type="file"]').setInputFiles({ name: "ui-test.png", mimeType: "image/png", buffer: png });
      await admin.getByRole("dialog").getByRole("button", { name: /upload/i }).click();
      await admin.getByRole("dialog").waitFor({ state: "detached" });
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
      await admin.waitForTimeout(1500);
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id }, include: { images: true } });
      assert.equal(row.images.length, 1, "image row not created");
      const blocks = (row.content as { content: { type: string; attrs?: { src?: string } }[] }).content;
      assert.ok(blocks.some((b) => b.type === "image" && b.attrs?.src === `/api/images/${row.images[0].id}`), "image node not saved");
    });

    await step("images can be resized (presets and drag) and cropped", async () => {
      type Img = { type: string; attrs?: { src?: string; widthPercent?: number | null; width?: number; height?: number } };
      const noteImage = async () => {
        const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id }, include: { images: true } });
        return { node: (row.content as { content: Img[] }).content.find((b) => b.type === "image")!, images: row.images };
      };
      const saved = async () => {
        await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
        await admin.waitForTimeout(1500);
      };
      const img = admin.locator(".note-content .note-image img");
      await img.click();
      await admin.getByRole("button", { name: "50%" }).click();
      await saved();
      assert.equal((await noteImage()).node.attrs?.widthPercent, 50);

      // Drag the right handle outwards: width grows.
      const handle = admin.getByRole("slider", { name: "Resize image from the right" });
      const box = (await handle.boundingBox())!;
      await admin.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await admin.mouse.down();
      await admin.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 8 });
      await admin.mouse.up();
      await saved();
      const afterDrag = (await noteImage()).node.attrs?.widthPercent ?? 0;
      assert.ok(afterDrag > 50 && afterDrag <= 100, `expected width > 50%, got ${afterDrag}`);

      // Crop: a new image (80% of each side by default) replaces the one in the note.
      const before = await noteImage();
      await img.click();
      await admin.getByRole("button", { name: "Crop" }).click();
      await admin.getByRole("dialog").getByRole("button", { name: "Apply crop" }).click();
      await admin.getByText("Image cropped").waitFor();
      await saved();
      const after = await noteImage();
      assert.equal(after.images.length, before.images.length + 1, "cropped image not stored");
      assert.notEqual(after.node.attrs?.src, before.node.attrs?.src, "note still points at the original");
      assert.ok((after.node.attrs?.width ?? 99) < 64 && (after.node.attrs?.height ?? 99) < 48, "cropped size not smaller");
      assert.equal(after.node.attrs?.widthPercent, afterDrag, "display width should survive a crop");
    });

    await step("images can be dragged sideways (text wraps) and moved up the note", async () => {
      type Block = { type: string; attrs?: { align?: string | null } };
      const blocks = async () =>
        ((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).content as { content: Block[] }).content;
      const saved = async () => {
        await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
        await admin.waitForTimeout(1500);
      };
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      const img = admin.locator(".note-content .note-image img");
      const drag = async (toX: number, toY: number) => {
        const b = (await img.boundingBox())!;
        await admin.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await admin.mouse.down();
        await admin.mouse.move(toX, toY, { steps: 10 });
        await admin.mouse.up();
      };

      // Sideways: drop near the right edge of the note -> floats right.
      const ed = (await editor.boundingBox())!;
      const ib = (await img.boundingBox())!;
      await drag(ed.x + ed.width - 30, ib.y + ib.height / 2);
      await saved();
      assert.equal((await blocks()).find((b) => b.type === "image")?.attrs?.align, "right");
      assert.equal(await admin.locator(".note-content .note-image").evaluate((el) => getComputedStyle(el).float), "right");

      // Up: drop above the first paragraph -> the image becomes the first block.
      const first = (await editor.locator("p").first().boundingBox())!;
      await drag(ed.x + 40, first.y + 2);
      await saved();
      const after = await blocks();
      assert.equal(after[0].type, "image", `image should be first, got ${after.map((b) => b.type).join(",")}`);
      assert.equal(after[0].attrs?.align, "left");
      assert.equal(after.filter((b) => b.type === "image").length, 1, "image duplicated");

      // Toolbar button: back to centre.
      await img.click();
      await admin.getByRole("button", { name: "Center", exact: true }).click();
      await saved();
      assert.equal((await blocks())[0].attrs?.align ?? null, null);
    });

    await step("toolbar alignment: aligns text, or the image when one is selected", async () => {
      const align = async () =>
        ((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).content as { content: { type: string; attrs?: { align?: string | null } }[] }).content.find(
          (b) => b.type === "image",
        )?.attrs?.align ?? null;
      const saved = async () => {
        await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
        await admin.waitForTimeout(1500);
      };
      await admin.getByRole("textbox", { name: "Topic notes" }).locator("h2").first().click();
      // Without an image selected the same buttons align text: centre the heading, then back to left.
      await admin.getByRole("button", { name: "Center text" }).click();
      await saved();
      const headingAlign = async () =>
        ((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).content as { content: { type: string; attrs?: { textAlign?: string } }[] }).content.find(
          (b) => b.type === "heading",
        )?.attrs?.textAlign ?? null;
      assert.equal(await headingAlign(), "center");
      assert.match((await admin.getByRole("textbox", { name: "Topic notes" }).locator("h2").first().getAttribute("style")) ?? "", /text-align: center/);
      await admin.getByRole("button", { name: "Align text left" }).click();
      await saved();
      assert.equal(await headingAlign(), null);
      await admin.locator(".note-content .note-image img").click();
      await admin.getByRole("button", { name: "Image right (text wraps on the left)" }).click();
      await saved();
      assert.equal(await align(), "right");
      await admin.getByRole("button", { name: "Image center" }).click();
      await saved();
      assert.equal(await align(), null);
    });

    await step("images can have a caption (saved, shown when reading, searchable)", async () => {
      await admin.locator(".note-content .note-image img").click();
      const input = admin.getByRole("textbox", { name: "Image caption" });
      await input.fill("Fig. 1 – Brachial plexus overview");
      await input.press("Enter");
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 });
      await admin.waitForTimeout(1500);
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      const node = (row.content as { content: { type: string; attrs?: { caption?: string } }[] }).content.find((b) => b.type === "image");
      assert.equal(node?.attrs?.caption, "Fig. 1 – Brachial plexus overview");
      assert.match(row.plainText, /Brachial plexus overview/);

      // Full-screen viewer shows the image with its caption; Esc closes it.
      await admin.locator(".note-content .note-image img").click();
      await admin.getByRole("button", { name: "View full screen" }).click();
      const viewer = admin.getByRole("dialog", { name: "Fig. 1 – Brachial plexus overview" });
      await viewer.waitFor();
      await viewer.getByRole("button", { name: "Actual size" }).click();
      await viewer.getByRole("button", { name: "Fit to screen" }).waitFor();
      await admin.keyboard.press("Escape");
      await viewer.waitFor({ state: "detached" });
    });

    await step("deleting an image removes it from the note and storage; undo does not restore it", async () => {
      const before = await db.image.count({ where: { topicId: topic.id } });
      await admin.locator(".note-content .note-image img").click();
      await admin.getByRole("button", { name: "Delete image" }).click();
      await admin.getByRole("alertdialog").getByRole("button", { name: "Delete image" }).click();
      await admin.getByText("Image deleted").waitFor();
      await admin.locator(".note-content .note-image").waitFor({ state: "detached" });
      await admin.getByRole("textbox", { name: "Topic notes" }).locator("p").last().click();
      for (let i = 0; i < 5; i++) await admin.keyboard.press("Control+z");
      await admin.waitForTimeout(2500);
      assert.equal(await admin.locator(".note-content .note-image").count(), 0, "undo restored a deleted image");
      const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
      assert.ok(!JSON.stringify(row.content).includes('"image"'), "image node still saved");
      assert.equal(await db.image.count({ where: { topicId: topic.id } }), before - 1, "image row not deleted");
    });

    await step("Save hides the toolbar and makes the note read-only again", async () => {
      await admin.getByRole("button", { name: "Save UI Closures" }).click();
      await admin.getByRole("toolbar", { name: "Formatting" }).waitFor({ state: "detached" });
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      assert.equal(await editor.getAttribute("contenteditable"), "false");
      const leftovers = admin.locator('[aria-label^="Resize image"], .note-image button');
      assert.equal(await leftovers.count(), 0, `image controls still shown: ${await leftovers.evaluateAll((els) => els.map((e) => e.outerHTML.slice(0, 160)).join(" | "))}`);
    });

    await step("Cancel reverts every change made since Edit was clicked", async () => {
      const editor = admin.getByRole("textbox", { name: "Topic notes" });
      const before = JSON.stringify((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).content);
      await admin.getByRole("button", { name: "Edit UI Closures" }).click();
      await admin.getByRole("toolbar", { name: "Formatting" }).waitFor();
      await editor.locator("h2").first().click();
      await admin.keyboard.press("End");
      await admin.keyboard.press("Enter");
      await admin.keyboard.type("temporary sentence one");
      await admin.getByRole("status").filter({ hasText: "Saved" }).first().waitFor({ timeout: 10000 }); // autosaved…
      await admin.keyboard.press("Enter");
      await admin.keyboard.type("temporary sentence two");
      await admin.getByRole("button", { name: "Cancel editing UI Closures" }).click();
      await admin.getByRole("alertdialog").getByRole("button", { name: "Discard changes" }).click();
      await admin.getByRole("toolbar", { name: "Formatting" }).waitFor({ state: "detached" });
      assert.equal(await editor.getByText(/temporary sentence/).count(), 0, "reverted text still shown");
      await admin.waitForTimeout(2500);
      const after = (await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).content;
      assert.ok(!JSON.stringify(after).includes("temporary sentence"), "reverted text still saved");
      assert.equal(JSON.stringify(after).length, before.length, "content should match the pre-edit copy");
    });

    await step("admin can create a topic", async () => {
      await admin.getByRole("button", { name: "New topic" }).first().click();
      await admin.getByLabel("Title").fill("Second UI topic");
      await admin.getByRole("button", { name: "Create" }).click();
      await admin.getByText("Topic created").waitFor();
      assert.equal(await db.topic.count({ where: { folderId: folder.id } }), 2);
    });

    await step("Ctrl+K search finds a topic and opens it", async () => {
      await admin.goto(`${BASE}/`);
      await admin.waitForLoadState("networkidle");
      await admin.keyboard.press("Control+k");
      await admin.getByRole("dialog").waitFor();
      await admin.getByRole("textbox", { name: "Search" }).fill("autosaved");
      const result = admin.getByRole("listbox", { name: "Search results" }).getByRole("link").first();
      await result.waitFor();
      assert.match(await result.innerText(), /UI Closures/);
      await admin.locator("mark.hl").first().waitFor();
      await result.click();
      await admin.waitForURL(new RegExp(`/folders/${folder.id}\\?topic=${topic.id}`));
      await admin.getByRole("textbox", { name: "Topic notes" }).waitFor();
    });

    // ── Reader ───────────────────────────────────────────────────────────
    const readerCtx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const reader = await readerCtx.newPage();
    watch(reader);

    await step("reader sees read-only content with no admin controls", async () => {
      await login(reader, READER.email, READER.password);
      await reader.goto(`${BASE}/folders/${folder.id}`);
      await reader.getByRole("button", { name: /^UI Closures/ }).click();
      await reader.locator(".note-content").getByText("Autosaved sentence from the browser.").waitFor();
      assert.equal(await reader.getByRole("toolbar", { name: "Formatting" }).count(), 0);
      assert.equal(await reader.getByRole("button", { name: "New topic" }).count(), 0);
      assert.equal(await reader.getByRole("button", { name: "Drag to reorder" }).count(), 0);
      assert.equal(await reader.getByRole("button", { name: "New folder" }).count(), 0);
      assert.equal(await reader.getByRole("button", { name: /Actions for/ }).count(), 0);
      assert.equal(await reader.locator('[contenteditable="true"]').count(), 0);
      await reader.getByRole("button", { name: "Copy code" }).waitFor();
      await reader.screenshot({ path: path.join(SHOTS, "3-reader-view.png"), fullPage: true });
    });

    await step("dark theme toggles", async () => {
      await reader.getByRole("button", { name: "Change theme" }).click();
      await reader.getByRole("menuitem", { name: "Dark" }).click();
      assert.match((await reader.locator("html").getAttribute("class")) ?? "", /dark/);
      await reader.screenshot({ path: path.join(SHOTS, "4-reader-dark.png") });
    });

    await step("offline: every note is saved; an unvisited folder can be read and searched offline", async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
      const o = await ctx.newPage(); // not watched: offline fetch failures are expected here
      try {
        await login(o, READER.email, READER.password);
        await o.waitForTimeout(1500);
        if (!(await o.evaluate(async () => !!(await navigator.serviceWorker?.getRegistration())))) {
          results.push("  – offline check skipped (no service worker: dev server)");
          return;
        }
        await o.waitForFunction(() => !!localStorage.getItem("notes-offline-sync"), null, { timeout: 90_000 });
        await ctx.setOffline(true);
        await o.getByRole("status").filter({ hasText: "Offline" }).waitFor();
        await o.getByRole("tree").getByRole("link", { name: "UI Offline Folder" }).click();
        await o.getByRole("button", { name: /^UI Offline topic/ }).click({ timeout: 20_000 });
        await o.locator(".note-content").getByText("Readable without a connection").waitFor();
        assert.equal(await o.locator('[contenteditable="true"]').count(), 0, "offline copy must be read-only");

        await o.keyboard.press("Control+k");
        await o.getByRole("dialog").waitFor();
        await o.getByRole("textbox", { name: "Search" }).fill("without a connection");
        await o.getByRole("listbox", { name: "Search results" }).getByRole("link", { name: /UI Offline topic/ }).waitFor({ timeout: 10_000 });
        await o.screenshot({ path: path.join(SHOTS, "5-offline-search.png") });
      } finally {
        await ctx.setOffline(false);
        await ctx.close();
      }
    });

    // ── Mobile ───────────────────────────────────────────────────────────
    await step("mobile layout: drawer navigation and accordion", async () => {
      const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const m = await mobileCtx.newPage();
      watch(m);
      await login(m, READER.email, READER.password);
      assert.equal(await m.getByRole("tree", { name: "Folders" }).isVisible(), false);
      await m.getByRole("button", { name: "Open navigation" }).tap();
      const drawer = m.getByRole("dialog");
      await drawer.getByRole("link", { name: "UI Test Folder" }).tap();
      await m.waitForURL(new RegExp(`/folders/${folder.id}`));
      await m.getByRole("button", { name: /^UI Closures/ }).tap();
      await m.locator(".note-content pre").waitFor();
      const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      assert.equal(overflow, false, "page scrolls horizontally on mobile");
      await m.screenshot({ path: path.join(SHOTS, "5-mobile.png"), fullPage: true });
      await mobileCtx.close();
    });

    await step("sidebar drag: quick drags do nothing, press-and-hold moves, Undo restores", async () => {
      const source = await db.folder.create({ data: { name: "UI Drag Source", position: 9998 } });
      try {
        await admin.goto(`${BASE}/`);
        await admin.waitForLoadState("networkidle");
        const tree = admin.getByRole("tree", { name: "Folders" });
        const src = (await tree.getByRole("link", { name: "UI Drag Source" }).boundingBox())!;
        const dst = (await tree.getByRole("link", { name: "UI Test Folder" }).boundingBox())!;
        const drag = async (holdMs: number) => {
          await admin.mouse.move(src.x + 20, src.y + src.height / 2);
          await admin.mouse.down();
          await admin.waitForTimeout(holdMs);
          await admin.mouse.move(dst.x + 20, dst.y + dst.height / 2, { steps: 12 });
          await admin.waitForTimeout(150);
          await admin.mouse.up();
        };
        // 1) Quick sweep: must NOT move anything.
        await drag(0);
        await admin.waitForTimeout(800);
        assert.equal((await db.folder.findUniqueOrThrow({ where: { id: source.id } })).parentId, null, "quick drag moved a folder");
        // 2) Press-and-hold drag onto the middle of the target: moves inside.
        await admin.goto(`${BASE}/`);
        await admin.waitForLoadState("networkidle");
        await drag(450);
        await admin.getByText(/Moved “UI Drag Source” into “UI Test Folder”/).waitFor();
        assert.equal((await db.folder.findUniqueOrThrow({ where: { id: source.id } })).parentId, folder.id);
        // 3) Undo puts it back at the top level.
        await admin.getByRole("button", { name: "Undo" }).click();
        await admin.getByText("Move undone").waitFor();
        assert.equal((await db.folder.findUniqueOrThrow({ where: { id: source.id } })).parentId, null);
      } finally {
        await db.folder.deleteMany({ where: { id: source.id } });
      }
    });

    await step("no client-side errors were logged", async () => {
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
    // Safety net: never cascade-delete folders the test did not create.
    const rescued = await db.folder.updateMany({ where: { parentId: folder.id }, data: { parentId: null } });
    if (rescued.count) console.warn(`⚠ moved ${rescued.count} pre-existing folder(s) out of the test folder before cleanup`);
    await db.folder.deleteMany({ where: { id: { in: [folder.id, offlineFolder.id] } } });
    await db.user.deleteMany({ where: { email: READER.email } });
    await db.$disconnect();
  }

  console.log(results.join("\n"));
  console.log(`\n${results.length - failed}/${results.length} UI checks passed · screenshots: ${SHOTS}`);
  if (failed) process.exitCode = 1;
}

main();

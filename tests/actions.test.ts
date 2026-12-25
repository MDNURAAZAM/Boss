/**
 * Integration tests: real server actions + real PostgreSQL (test database).
 * Only the session lookup (`auth()`) and Next's cache revalidation are mocked.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string; role: string } } }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(async () => session.current) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/lib/db";
import { createFolder, deleteFolder, moveFolder, renameFolder } from "@/actions/folders";
import {
  createTopic,
  deleteTopic,
  moveTopic,
  recordTopicView,
  reorderTopics,
  updateTopic,
} from "@/actions/topics";
import { deleteImage } from "@/actions/images";
import { createUser, deleteUser, updateUserRole } from "@/actions/users";
import { searchKnowledgeBase } from "@/lib/queries";

let admin: { id: string };
let reader: { id: string };

const asAdmin = () => (session.current = { user: { id: admin.id, role: "ADMIN" } });
const asReader = () => (session.current = { user: { id: reader.id, role: "USER" } });
const asAnon = () => (session.current = null);

const ok = <T,>(r: { ok: boolean; data?: T; error?: string }): T => {
  if (!r.ok) throw new Error(`expected ok, got: ${r.error}`);
  return r.data as T;
};

beforeEach(async () => {
  await db.$executeRawUnsafe('TRUNCATE "TopicView", "Image", "Topic", "Folder", "User" CASCADE');
  admin = await db.user.create({ data: { email: "admin@test.local", passwordHash: "x", role: "ADMIN" } });
  reader = await db.user.create({ data: { email: "reader@test.local", passwordHash: "x", role: "USER" } });
});

afterAll(async () => {
  await db.$disconnect();
});

describe("authorization – every write is enforced on the server", () => {
  it("rejects all write actions for regular users and anonymous visitors", async () => {
    asAdmin();
    const folder = ok(await createFolder({ name: "F", parentId: null }));
    const topic = ok(await createTopic({ folderId: folder.id, title: "T" }));
    const other = ok(await createFolder({ name: "G", parentId: null }));
    const image = await db.image.create({
      data: { topicId: topic.id, storageKey: "topics/x/y.webp", fileName: "y", mimeType: "image/webp", fileSize: 1 },
    });

    const attempts = () => [
      createFolder({ name: "Hack", parentId: null }),
      renameFolder({ id: folder.id, name: "Hacked" }),
      moveFolder({ id: folder.id, parentId: other.id }),
      deleteFolder({ id: folder.id }),
      createTopic({ folderId: folder.id, title: "Hack" }),
      updateTopic({ id: topic.id, expectedVersion: 1, title: "Hacked" }),
      updateTopic({ id: topic.id, expectedVersion: 1, content: { type: "doc", content: [] } }),
      reorderTopics({ folderId: folder.id, orderedIds: [topic.id] }),
      moveTopic({ id: topic.id, folderId: other.id }),
      deleteTopic({ id: topic.id }),
      deleteImage({ id: image.id }),
      createUser({ email: "x@test.local", password: "long-enough-password", role: "ADMIN" }),
      updateUserRole({ id: reader.id, role: "ADMIN" }),
      deleteUser({ id: admin.id }),
    ];

    asReader();
    for (const r of await Promise.all(attempts())) {
      expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
    }
    asAnon();
    for (const r of await Promise.all(attempts())) {
      expect(r).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
    }

    // Nothing changed in the database.
    expect(await db.folder.count()).toBe(2);
    expect((await db.folder.findUniqueOrThrow({ where: { id: folder.id } })).name).toBe("F");
    expect((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).title).toBe("T");
    expect(await db.image.count()).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: reader.id } })).role).toBe("USER");
  });

  it("uses the role from the database, not the session token", async () => {
    // Session claims ADMIN, but the DB says USER (e.g. demoted after login).
    session.current = { user: { id: reader.id, role: "ADMIN" } };
    expect(await createFolder({ name: "X", parentId: null })).toMatchObject({ ok: false, code: "FORBIDDEN" });
    // Deleted account with a still-valid token.
    session.current = { user: { id: "cdeletedaccount0000000000", role: "ADMIN" } };
    expect(await createFolder({ name: "X", parentId: null })).toMatchObject({ ok: false, code: "UNAUTHENTICATED" });
  });

  it("lets readers record their own topic views", async () => {
    asAdmin();
    const folder = ok(await createFolder({ name: "F", parentId: null }));
    const topic = ok(await createTopic({ folderId: folder.id, title: "T" }));
    asReader();
    ok(await recordTopicView(topic.id));
    expect(await db.topicView.count({ where: { userId: reader.id } })).toBe(1);
  });
});

describe("folders", () => {
  it("supports unlimited nesting, rename and ordering", async () => {
    asAdmin();
    let parent: string | null = null;
    for (let depth = 0; depth < 25; depth++) {
      parent = ok(await createFolder({ name: `Level ${depth}`, parentId: parent })).id;
    }
    expect(await db.folder.count()).toBe(25);
    ok(await renameFolder({ id: parent!, name: "Deepest" }));
    expect((await db.folder.findUniqueOrThrow({ where: { id: parent! } })).name).toBe("Deepest");

    const a = ok(await createFolder({ name: "A", parentId: null }));
    const b = ok(await createFolder({ name: "B", parentId: null }));
    const roots = await db.folder.findMany({ where: { parentId: null }, orderBy: { position: "asc" } });
    expect(roots.map((r) => r.name)).toEqual(["Level 0", "A", "B"]);
    // Reorder: move B to the front.
    ok(await moveFolder({ id: b.id, parentId: null, index: 0 }));
    const reordered = await db.folder.findMany({ where: { parentId: null }, orderBy: { position: "asc" } });
    expect(reordered.map((r) => r.name)).toEqual(["B", "Level 0", "A"]);
    expect(a).toBeTruthy();
  });

  it("prevents moving a folder into itself or its descendants", async () => {
    asAdmin();
    const a = ok(await createFolder({ name: "A", parentId: null }));
    const b = ok(await createFolder({ name: "B", parentId: a.id }));
    const c = ok(await createFolder({ name: "C", parentId: b.id }));
    expect(await moveFolder({ id: a.id, parentId: a.id })).toMatchObject({ ok: false });
    expect(await moveFolder({ id: a.id, parentId: c.id })).toMatchObject({ ok: false });
    expect((await db.folder.findUniqueOrThrow({ where: { id: a.id } })).parentId).toBeNull();
    // A valid move works.
    ok(await moveFolder({ id: c.id, parentId: null }));
    expect((await db.folder.findUniqueOrThrow({ where: { id: c.id } })).parentId).toBeNull();
  });

  it("cascades deletes through subfolders, topics, images and views", async () => {
    asAdmin();
    const a = ok(await createFolder({ name: "A", parentId: null }));
    const b = ok(await createFolder({ name: "B", parentId: a.id }));
    const keep = ok(await createFolder({ name: "Keep", parentId: null }));
    const t = ok(await createTopic({ folderId: b.id, title: "Deep topic" }));
    ok(await createTopic({ folderId: keep.id, title: "Kept topic" }));
    await db.image.create({ data: { topicId: t.id, storageKey: "topics/t/1.webp", fileName: "1", mimeType: "image/webp", fileSize: 1 } });
    await db.topicView.create({ data: { userId: reader.id, topicId: t.id } });

    const res = ok(await deleteFolder({ id: a.id }));
    expect(res.deletedFolders).toBe(2);
    expect(await db.folder.findMany({ select: { name: true } })).toEqual([{ name: "Keep" }]);
    expect(await db.topic.count()).toBe(1);
    expect(await db.image.count()).toBe(0);
    expect(await db.topicView.count()).toBe(0);
  });
});

describe("topics", () => {
  it("creates, saves sanitized content, and bumps versions", async () => {
    asAdmin();
    const folder = ok(await createFolder({ name: "JS", parentId: null }));
    const topic = ok(await createTopic({ folderId: folder.id, title: "Closures" }));
    expect(topic.version).toBe(1);

    const saved = ok(
      await updateTopic({
        id: topic.id,
        expectedVersion: 1,
        content: {
          type: "doc",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Closures capture scope", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
            { type: "codeBlock", attrs: { language: "javascript" }, content: [{ type: "text", text: "const counter = () => n++;" }] },
            { type: "evilWidget", attrs: { html: "<img src=x onerror=alert(1)>" } },
          ],
        },
      }),
    );
    expect(saved.version).toBe(2);
    const row = await db.topic.findUniqueOrThrow({ where: { id: topic.id } });
    expect(JSON.stringify(row.content)).not.toContain("javascript:");
    expect(JSON.stringify(row.content)).not.toContain("evilWidget");
    expect(row.plainText).toContain("const counter");
    expect(row.updatedById).toBe(admin.id);
  });

  it("detects concurrent edits instead of overwriting (optimistic concurrency)", async () => {
    asAdmin();
    const folder = ok(await createFolder({ name: "F", parentId: null }));
    const topic = ok(await createTopic({ folderId: folder.id, title: "Original" }));

    ok(await updateTopic({ id: topic.id, expectedVersion: 1, title: "Tab A" }));
    const stale = await updateTopic({ id: topic.id, expectedVersion: 1, title: "Tab B" });
    expect(stale).toMatchObject({ ok: false, code: "CONFLICT" });
    expect((await db.topic.findUniqueOrThrow({ where: { id: topic.id } })).title).toBe("Tab A");

    // Two simultaneous saves with the same base version: exactly one wins.
    const results = await Promise.all([
      updateTopic({ id: topic.id, expectedVersion: 2, title: "Race 1" }),
      updateTopic({ id: topic.id, expectedVersion: 2, title: "Race 2" }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)[0]).toMatchObject({ code: "CONFLICT" });

    await db.topic.delete({ where: { id: topic.id } });
    expect(await updateTopic({ id: topic.id, expectedVersion: 3, title: "x" })).toMatchObject({ code: "NOT_FOUND" });
  });

  it("validates input", async () => {
    asAdmin();
    const folder = ok(await createFolder({ name: "F", parentId: null }));
    expect(await createTopic({ folderId: folder.id, title: "   " })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await createTopic({ folderId: "not-an-id", title: "x" })).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(await createFolder({ name: "x", parentId: "cnonexistent0000000000000" })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    const t = ok(await createTopic({ folderId: folder.id, title: "T" }));
    expect(await updateTopic({ id: t.id, expectedVersion: 1, content: "<script>" })).toMatchObject({ ok: false });
  });

  it("reorders and moves topics", async () => {
    asAdmin();
    const f = ok(await createFolder({ name: "F", parentId: null }));
    const g = ok(await createFolder({ name: "G", parentId: null }));
    const ids = [];
    for (const title of ["one", "two", "three"]) ids.push(ok(await createTopic({ folderId: f.id, title })).id);

    ok(await reorderTopics({ folderId: f.id, orderedIds: [ids[2], ids[0], ids[1]] }));
    const order = await db.topic.findMany({ where: { folderId: f.id }, orderBy: { position: "asc" } });
    expect(order.map((t) => t.title)).toEqual(["three", "one", "two"]);

    // Partial or foreign lists are rejected.
    expect(await reorderTopics({ folderId: f.id, orderedIds: [ids[0]] })).toMatchObject({ code: "CONFLICT" });

    ok(await moveTopic({ id: ids[0], folderId: g.id }));
    expect((await db.topic.findUniqueOrThrow({ where: { id: ids[0] } })).folderId).toBe(g.id);
  });

  it("removes a deleted image from the topic body", async () => {
    asAdmin();
    const f = ok(await createFolder({ name: "F", parentId: null }));
    const t = ok(await createTopic({ folderId: f.id, title: "T" }));
    const img = await db.image.create({ data: { topicId: t.id, storageKey: "topics/t/del.webp", fileName: "d", mimeType: "image/webp", fileSize: 1 } });
    ok(
      await updateTopic({
        id: t.id,
        expectedVersion: 1,
        content: { type: "doc", content: [{ type: "image", attrs: { src: `/api/images/${img.id}` } }, { type: "paragraph", content: [{ type: "text", text: "after" }] }] },
      }),
    );
    const res = ok(await deleteImage({ id: img.id }));
    expect(res.updated?.version).toBe(3);
    const row = await db.topic.findUniqueOrThrow({ where: { id: t.id } });
    expect(JSON.stringify(row.content)).not.toContain(img.id);
    expect(JSON.stringify(row.content)).toContain("after");
  });
});

describe("search", () => {
  it("finds folders, titles, body text and code with paths", async () => {
    asAdmin();
    const prog = ok(await createFolder({ name: "Programming", parentId: null }));
    const js = ok(await createFolder({ name: "JavaScript", parentId: prog.id }));
    const t1 = ok(await createTopic({ folderId: js.id, title: "Closures" }));
    const t2 = ok(await createTopic({ folderId: js.id, title: "Promises" }));
    ok(await updateTopic({
      id: t1.id,
      expectedVersion: 1,
      content: { type: "doc", content: [{ type: "codeBlock", attrs: { language: "javascript" }, content: [{ type: "text", text: "function makeCounter() { let n = 0; }" }] }] },
    }));
    ok(await updateTopic({
      id: t2.id,
      expectedVersion: 1,
      content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "A promise represents an eventual value." }] }] },
    }));

    asReader(); // search is read access
    const byTitle = await searchKnowledgeBase("closures");
    expect(byTitle[0]).toMatchObject({ kind: "topic", title: "Closures", path: ["Programming", "JavaScript"] });

    const byCode = await searchKnowledgeBase("makeCounter");
    expect(byCode.some((r) => r.kind === "topic" && r.id === t1.id)).toBe(true);

    const byPrefix = await searchKnowledgeBase("eventu");
    expect(byPrefix.some((r) => r.kind === "topic" && r.id === t2.id && r.snippet.includes("eventual"))).toBe(true);

    const byFolder = await searchKnowledgeBase("javascr");
    expect(byFolder[0]).toMatchObject({ kind: "folder", title: "JavaScript", path: ["Programming"] });

    expect(await searchKnowledgeBase("zzzz-nothing")).toEqual([]);
    // Special characters are handled safely (no SQL / tsquery syntax errors).
    await expect(searchKnowledgeBase("'); DROP TABLE \"Topic\"; -- & | ! :* %_")).resolves.toBeInstanceOf(Array);
    expect(await db.topic.count()).toBe(2);
  });
});

describe("users", () => {
  it("admins manage users but cannot lock themselves out", async () => {
    asAdmin();
    const u = ok(await createUser({ email: "New@Test.local", password: "a-very-long-password", role: "USER" }));
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).email).toBe("new@test.local");
    expect(await createUser({ email: "new@test.local", password: "a-very-long-password", role: "USER" })).toMatchObject({ code: "CONFLICT" });
    expect(await createUser({ email: "short@test.local", password: "short", role: "USER" })).toMatchObject({ code: "VALIDATION" });
    expect(await updateUserRole({ id: admin.id, role: "USER" })).toMatchObject({ ok: false });
    expect(await deleteUser({ id: admin.id })).toMatchObject({ ok: false });
    ok(await deleteUser({ id: u.id }));
  });
});

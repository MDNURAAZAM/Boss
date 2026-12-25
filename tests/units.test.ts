import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { cleanFileName, processImage, sniffImageType } from "@/lib/image-processing";
import { rateLimit } from "@/lib/rate-limit";
import { ancestorIds, buildTree, descendantIds, type FlatFolder } from "@/lib/folder-tree";
import { createFolderSchema, updateTopicSchema } from "@/lib/validation";

describe("image validation", () => {
  it("detects real image types from magic bytes", async () => {
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#f00" } }).png().toBuffer();
    const jpg = await sharp(png).jpeg().toBuffer();
    const webp = await sharp(png).webp().toBuffer();
    expect(sniffImageType(png)).toBe("image/png");
    expect(sniffImageType(jpg)).toBe("image/jpeg");
    expect(sniffImageType(webp)).toBe("image/webp");
  });

  it("rejects SVG, HTML and other files regardless of claimed type", () => {
    expect(sniffImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(sniffImageType(Buffer.from("<!doctype html><script>alert(1)</script>"))).toBeNull();
    expect(sniffImageType(Buffer.from("%PDF-1.7 ........"))).toBeNull();
    expect(sniffImageType(Buffer.alloc(4))).toBeNull();
  });

  it("re-encodes to WebP, strips metadata and downsizes huge images", async () => {
    const big = await sharp({ create: { width: 4000, height: 1000, channels: 3, background: "#09f" } })
      .withMetadata({ exif: { IFD0: { Copyright: "secret-gps" } } })
      .jpeg()
      .toBuffer();
    const out = await processImage(big, "image/jpeg");
    expect(out.mimeType).toBe("image/webp");
    expect(out.width).toBe(2400);
    expect(out.height).toBe(600);
    const meta = await sharp(out.buffer).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("cleans file names", () => {
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("C:\\Users\\me\\photo <1>.png")).toBe("photo _1_.png");
  });
});

describe("rateLimit", () => {
  it("blocks after the limit within the window", () => {
    const key = `t-${Math.random()}`;
    for (let i = 0; i < 3; i++) expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    const blocked = rateLimit(key, 3, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
  });
});

describe("folder tree helpers", () => {
  const f = (id: string, parentId: string | null, position = 0): FlatFolder => ({ id, name: id, parentId, position, topicCount: 0 });
  const folders = [f("a", null, 1), f("b", null, 0), f("a1", "a"), f("a1x", "a1"), f("b1", "b")];

  it("builds an ordered tree", () => {
    const tree = buildTree(folders);
    expect(tree.map((n) => n.id)).toEqual(["b", "a"]);
    expect(tree[1].children[0].children[0].id).toBe("a1x");
  });

  it("computes ancestors and descendants", () => {
    expect(ancestorIds(folders, "a1x")).toEqual(["a1", "a"]);
    expect([...descendantIds(folders, "a")].sort()).toEqual(["a1", "a1x"]);
  });
});

describe("validation schemas", () => {
  it("rejects empty / control-character names and bad ids", () => {
    expect(createFolderSchema.safeParse({ name: "  ", parentId: null }).success).toBe(false);
    expect(createFolderSchema.safeParse({ name: "a\u0000b", parentId: null }).success).toBe(false);
    expect(createFolderSchema.safeParse({ name: "ok", parentId: "'; DROP TABLE" }).success).toBe(false);
    expect(createFolderSchema.safeParse({ name: "x".repeat(121), parentId: null }).success).toBe(false);
    expect(createFolderSchema.safeParse({ name: " JavaScript ", parentId: null }).data?.name).toBe("JavaScript");
  });

  it("requires something to update", () => {
    expect(updateTopicSchema.safeParse({ id: "c".repeat(25), expectedVersion: 1 }).success).toBe(false);
  });
});

describe("timeAgo", async () => {
  const { timeAgo } = await import("@/lib/format");
  const now = Date.parse("2026-12-25T12:00:00Z");
  it("formats past times and tolerates small clock skew", () => {
    expect(timeAgo(new Date(now - 20_000), now)).toBe("just now");
    expect(timeAgo(new Date(now + 45_000), now)).toBe("just now"); // server clock slightly ahead
    expect(timeAgo(new Date(now - 5 * 60_000), now)).toBe("5 minutes ago");
    expect(timeAgo(new Date(now - 26 * 3_600_000), now)).toBe("yesterday");
  });
});

import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/**
 * Object storage abstraction.
 * - S3 driver (AWS S3, Cloudflare R2, MinIO, RustFS, ...) when S3_BUCKET is set.
 * - Local filesystem driver otherwise (development convenience only).
 * Objects are private; they are only ever served through /api/images/[id],
 * which checks the session first.
 */
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream | Buffer; contentType?: string } | null>;
  deleteMany(keys: string[]): Promise<void>;
  ensureReady(): Promise<void>;
}

class S3Storage implements Storage {
  private client: S3Client;
  constructor(private bucket: string) {
    this.client = new S3Client({
      region: process.env.S3_REGION || "us-east-1",
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials:
        process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY
          ? {
              accessKeyId: process.env.S3_ACCESS_KEY_ID,
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
            }
          : undefined,
    });
  }

  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async get(key: string) {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      if (!res.Body) return null;
      return { body: res.Body.transformToWebStream(), contentType: res.ContentType };
    } catch (err) {
      if ((err as { name?: string }).name === "NoSuchKey") return null;
      throw err;
    }
  }

  async deleteMany(keys: string[]) {
    for (let i = 0; i < keys.length; i += 1000) {
      const chunk = keys.slice(i, i + 1000);
      if (!chunk.length) continue;
      await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.bucket,
          Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true },
        }),
      );
    }
  }

  async ensureReady() {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }
}

class LocalStorage implements Storage {
  constructor(private root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    // Guard against path traversal even though keys are generated server-side.
    if (!full.startsWith(path.resolve(this.root) + path.sep)) throw new Error("Invalid key");
    return full;
  }

  async put(key: string, body: Buffer) {
    const file = this.resolve(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
  }

  async get(key: string) {
    try {
      return { body: await fs.readFile(this.resolve(key)) };
    } catch {
      return null;
    }
  }

  async deleteMany(keys: string[]) {
    await Promise.all(keys.map((k) => fs.rm(this.resolve(k), { force: true })));
  }

  async ensureReady() {
    await fs.mkdir(this.root, { recursive: true });
  }
}

let instance: Storage | undefined;

export function getStorage(): Storage {
  if (!instance) {
    const bucket = process.env.S3_BUCKET;
    instance = bucket
      ? new S3Storage(bucket)
      : new LocalStorage(path.join(process.cwd(), "storage"));
  }
  return instance;
}

/** Deletes objects without failing the calling operation (DB is the source of truth). */
export async function deleteObjectsQuietly(keys: string[]) {
  if (!keys.length) return;
  try {
    await getStorage().deleteMany(keys);
  } catch (err) {
    console.error("[storage] failed to delete objects", keys.length, err);
  }
}

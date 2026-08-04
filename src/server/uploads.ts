import { Hono } from "hono";
import { getDb, setMeta } from "../db/client";
import { addKeyToDb } from "../db/queries";
import {
  abortUploads,
  completeMultipartUpload,
  createMultipartUpload,
  listIncompleteUploads,
  putObject,
  uploadPart,
} from "../r2/uploads";

export const uploadsApp = new Hono();

// Single-shot PUT is capped low — it buffers the whole file in server memory.
// Bigger files go through the multipart/* routes below instead.
const MAX_SINGLE_PUT_BYTES = 32 * 1024 * 1024;

function validateKey(key: string): string | null {
  if (!key.trim()) return "Path is required";
  if (key.includes("..")) return "Invalid path";
  if (key.startsWith("/")) return "Path must not start with /";
  return null;
}

function indexUploadedObject(key: string, size: number, lastModified: string): void {
  const db = getDb();
  addKeyToDb(db, key, size, lastModified);
  const count = (
    db.prepare("SELECT COUNT(*) as c FROM objects").get() as { c: number }
  ).c;
  setMeta("object_count", String(count));
}

uploadsApp.get("/api/uploads", async (c) => {
  try {
    const uploads = await listIncompleteUploads();
    return c.json({ uploads });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to list uploads" },
      500,
    );
  }
});

uploadsApp.post("/api/uploads/abort", async (c) => {
  const body = await c.req.json<{ uploads?: { key: string; uploadId: string }[] }>();
  const items = body.uploads ?? [];
  if (items.length === 0) return c.json({ error: "No uploads specified" }, 400);

  const result = await abortUploads(items);
  return c.json(result);
});

uploadsApp.post("/api/uploads/file", async (c) => {
  const form = await c.req.formData();
  const file = form.get("file");
  const path = form.get("path");

  if (!(file instanceof File)) return c.json({ error: "file is required" }, 400);
  if (typeof path !== "string") return c.json({ error: "path is required" }, 400);

  const key = path.trim();
  const keyError = validateKey(key);
  if (keyError) return c.json({ error: keyError }, 400);

  if (file.size > MAX_SINGLE_PUT_BYTES) {
    return c.json(
      {
        error: `File too large for a single PUT (max ${MAX_SINGLE_PUT_BYTES / 1024 / 1024}MB) — use the multipart upload path instead`,
      },
      400,
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const { size, lastModified } = await putObject(key, bytes, file.type);
  indexUploadedObject(key, size, lastModified);

  return c.json({ key, size, lastModified });
});

uploadsApp.post("/api/uploads/multipart/create", async (c) => {
  const body = await c.req.json<{ path?: string; contentType?: string }>();
  const key = (body.path ?? "").trim();
  const keyError = validateKey(key);
  if (keyError) return c.json({ error: keyError }, 400);

  try {
    const uploadId = await createMultipartUpload(key, body.contentType);
    return c.json({ key, uploadId });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to start upload" },
      500,
    );
  }
});

uploadsApp.put("/api/uploads/multipart/part", async (c) => {
  const key = c.req.query("key");
  const uploadId = c.req.query("uploadId");
  const partNumber = parseInt(c.req.query("partNumber") ?? "", 10);

  if (!key || !uploadId || !Number.isFinite(partNumber) || partNumber < 1) {
    return c.json({ error: "key, uploadId and partNumber are required" }, 400);
  }

  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.byteLength === 0) return c.json({ error: "Empty part" }, 400);

  try {
    const etag = await uploadPart(key, uploadId, partNumber, bytes);
    return c.json({ partNumber, etag });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Part upload failed" },
      500,
    );
  }
});

uploadsApp.post("/api/uploads/multipart/complete", async (c) => {
  const body = await c.req.json<{
    key?: string;
    uploadId?: string;
    parts?: { partNumber: number; etag: string }[];
    size?: number;
  }>();

  const key = (body.key ?? "").trim();
  const uploadId = body.uploadId ?? "";
  const parts = body.parts ?? [];
  const size = body.size ?? 0;

  if (!key || !uploadId || parts.length === 0) {
    return c.json({ error: "key, uploadId and parts are required" }, 400);
  }

  try {
    const { lastModified } = await completeMultipartUpload(key, uploadId, parts, size);
    indexUploadedObject(key, size, lastModified);
    return c.json({ key, size, lastModified });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Failed to complete upload" },
      500,
    );
  }
});

uploadsApp.post("/api/uploads/multipart/abort", async (c) => {
  const body = await c.req.json<{ key?: string; uploadId?: string }>();
  if (!body.key || !body.uploadId) {
    return c.json({ error: "key and uploadId are required" }, 400);
  }
  const result = await abortUploads([{ key: body.key, uploadId: body.uploadId }]);
  return c.json(result);
});

import { Hono } from "hono";
import {
  createBucket,
  deleteBucket,
  getActiveBucketId,
  listBuckets,
  openBucketDb,
  updateBucketMeta,
} from "../db/buckets";
import {
  getConfigPublic,
  saveConfig,
  type S3Config,
} from "../db/config";
import { closeDb, getDb, switchDb } from "../db/client";
import { resetR2Client } from "../r2/client";
import { isSyncRunning } from "./sync";

export const bucketsApp = new Hono();

bucketsApp.get("/api/buckets", (c) => {
  return c.json({ buckets: listBuckets() });
});

bucketsApp.post("/api/buckets", async (c) => {
  type CreateBody = {
    label?: string;
    activate?: boolean;
    accessKeyId?: string;
    secretAccessKey?: string;
    endpoint?: string;
    bucket?: string;
    publicBaseUrl?: string;
  };
  const body: CreateBody = await c.req.json<CreateBody>().catch(() => ({}));

  const created = createBucket({
    label: body.label,
    activate: body.activate,
    credentials:
      body.accessKeyId || body.endpoint || body.bucket
        ? {
            accessKeyId: body.accessKeyId,
            secretAccessKey: body.secretAccessKey,
            endpoint: body.endpoint,
            bucket: body.bucket,
            publicBaseUrl: body.publicBaseUrl,
          }
        : undefined,
  });

  if (created.active) {
    switchDb(created.id);
    resetR2Client();
    getDb();
  }

  return c.json(created, 201);
});

bucketsApp.put("/api/buckets/:id", async (c) => {
  const id = c.req.param("id");
  const body = await c.req.json<
    Partial<S3Config> & { label?: string; secretAccessKey?: string }
  >();

  const buckets = listBuckets();
  if (!buckets.some((b) => b.id === id)) {
    return c.json({ error: "Bucket not found" }, 404);
  }

  if (body.label !== undefined) {
    updateBucketMeta(id, { label: body.label });
  }

  const db = openBucketDb(id);
  let saved;
  try {
    saved = saveConfig(body, db);
  } finally {
    db.close();
  }

  const active = listBuckets().find((b) => b.id === id)!;
  if (active.active) {
    resetR2Client();
  }

  return c.json({ ...active, ...saved, label: active.label });
});

bucketsApp.delete("/api/buckets/:id", (c) => {
  if (isSyncRunning()) {
    return c.json({ error: "Cannot delete while sync is running" }, 409);
  }

  const id = c.req.param("id");
  try {
    // Close before rm — SQLite holds the file if this is the open DB.
    if (id === getActiveBucketId()) closeDb();
    const { activeId } = deleteBucket(id);
    switchDb(activeId);
    resetR2Client();
    getDb();
    return c.json({ ok: true, activeId, buckets: listBuckets() });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Delete failed";
    const status = message.includes("not found")
      ? 404
      : message.includes("last bucket")
        ? 400
        : 500;
    return c.json({ error: message }, status);
  }
});

bucketsApp.post("/api/buckets/:id/activate", (c) => {
  if (isSyncRunning()) {
    return c.json({ error: "Cannot switch bucket while sync is running" }, 409);
  }

  const id = c.req.param("id");
  try {
    switchDb(id);
    resetR2Client();
    getDb();
    return c.json({ ok: true, activeId: id, buckets: listBuckets() });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Activate failed";
    return c.json(
      { error: message },
      message.includes("not found") ? 404 : 500,
    );
  }
});

/** Full settings for a specific bucket (used when editing non-active in Settings). */
bucketsApp.get("/api/buckets/:id/settings", (c) => {
  const id = c.req.param("id");
  const meta = listBuckets().find((b) => b.id === id);
  if (!meta) return c.json({ error: "Bucket not found" }, 404);

  const db = openBucketDb(id);
  try {
    const pub = getConfigPublic(db);
    return c.json({ ...pub, id, label: meta.label });
  } finally {
    db.close();
  }
});

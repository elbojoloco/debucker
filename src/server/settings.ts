import { ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { Hono } from "hono";
import {
  getActiveBucketId,
  getRegistry,
  updateBucketMeta,
} from "../db/buckets";
import {
  getConfig,
  getConfigPublic,
  saveConfig,
  type S3Config,
} from "../db/config";
import { getDb } from "../db/client";
import { resetR2Client } from "../r2/client";

export const settingsApp = new Hono();

settingsApp.get("/api/settings", (c) => {
  const id = getActiveBucketId();
  const meta = getRegistry().buckets.find((b) => b.id === id);
  return c.json({
    ...getConfigPublic(getDb()),
    id,
    label: meta?.label ?? "Default",
  });
});

settingsApp.put("/api/settings", async (c) => {
  const body = await c.req.json<Partial<S3Config> & { label?: string }>();
  const id = getActiveBucketId();
  if (body.label !== undefined) {
    updateBucketMeta(id, { label: body.label });
  }
  const saved = saveConfig(body, getDb());
  resetR2Client();
  const meta = getRegistry().buckets.find((b) => b.id === id);
  return c.json({ ...saved, id, label: meta?.label ?? "Default" });
});

settingsApp.post("/api/settings/test", async (c) => {
  const body: Partial<S3Config> = await c.req
    .json<Partial<S3Config>>()
    .catch(() => ({}));
  const current = getConfigPublic(getDb());

  const accessKeyId = body.accessKeyId?.trim() || current.accessKeyId;
  const secretFromBody =
    body.secretAccessKey &&
    body.secretAccessKey !== current.secretAccessKey &&
    body.secretAccessKey.trim() !== ""
      ? body.secretAccessKey
      : null;
  const stored = getConfig(getDb());
  const secretAccessKey = secretFromBody ?? stored?.secretAccessKey ?? "";
  const endpoint = body.endpoint?.trim() || current.endpoint;
  const bucket = body.bucket?.trim() || current.bucket;
  const region = body.region?.trim() || current.region || "auto";

  if (!accessKeyId || !secretAccessKey || !endpoint || !bucket) {
    return c.json({ ok: false, error: "All connection fields are required" }, 400);
  }

  const client = new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
  });

  try {
    await client.send(
      new ListObjectsV2Command({ Bucket: bucket, MaxKeys: 1 }),
    );
    return c.json({ ok: true, message: `Connected to bucket "${bucket}"` });
  } catch (err) {
    // AWS SDK often surfaces as name "UnknownError" with a thin message
    const e = err as Error & { Code?: string };
    const parts = [
      e.name && e.name !== "Error" ? e.name : null,
      e.Code,
      e.message,
    ].filter(Boolean);
    return c.json({
      ok: false,
      error: parts.join(": ") || "Connection failed",
    });
  }
});

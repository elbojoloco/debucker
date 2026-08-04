import {
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";
import { createWriteStream } from "fs";
import type { Database } from "bun:sqlite";
import { getPathsJsonl, setMeta } from "../db/client";
import type { S3Config } from "../db/config";
import { rebuildFts } from "../db/fts";
import { parseKey } from "../db/parse-key";

const BATCH_SIZE = 500;

async function countIncompleteUploads(
  client: S3Client,
  bucket: string,
): Promise<number> {
  let count = 0;
  let keyMarker: string | undefined;
  let uploadIdMarker: string | undefined;
  do {
    const res = await client.send(
      new ListMultipartUploadsCommand({
        Bucket: bucket,
        KeyMarker: keyMarker,
        UploadIdMarker: uploadIdMarker,
      }),
    );
    count += res.Uploads?.length ?? 0;
    keyMarker = res.IsTruncated ? res.NextKeyMarker : undefined;
    uploadIdMarker = res.IsTruncated ? res.NextUploadIdMarker : undefined;
  } while (keyMarker);
  return count;
}

export type SyncProgressEvent =
  | { type: "start"; bucket: string }
  | { type: "progress"; listed: number }
  | { type: "phase"; phase: "listing" | "fts" }
  | { type: "done"; listed: number }
  | { type: "error"; message: string };

export async function runBucketSync(
  db: Database,
  config: S3Config,
  emit: (e: SyncProgressEvent) => void,
): Promise<number> {
  emit({ type: "start", bucket: config.bucket });
  emit({ type: "phase", phase: "listing" });

  const client = new S3Client({
    region: config.region || "auto",
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
  });

  db.exec("DELETE FROM objects");

  const jsonlStream = createWriteStream(getPathsJsonl(), { encoding: "utf-8" });

  const insert = db.prepare(`
    INSERT INTO objects (key, prefix, filename, depth, size, last_modified)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  let continuationToken: string | undefined;
  let listed = 0;
  let batch: Array<{
    key: string;
    prefix: string;
    filename: string | null;
    depth: number;
    size: number | null;
    lastModified: string | null;
  }> = [];

  const flushBatch = () => {
    if (batch.length === 0) return;
    const n = batch.length;
    db.transaction(() => {
      for (const row of batch) {
        insert.run(
          row.key,
          row.prefix,
          row.filename,
          row.depth,
          row.size,
          row.lastModified,
        );
        jsonlStream.write(row.key + "\n");
      }
    })();
    batch = [];
    // Count what we actually flushed — not batchCapacity (final page is often < 500)
    listed += n;
    emit({ type: "progress", listed });
  };

  try {
    do {
      const response = await client.send(
        new ListObjectsV2Command({
          Bucket: config.bucket,
          ContinuationToken: continuationToken,
          MaxKeys: 1000,
        }),
      );

      for (const obj of response.Contents ?? []) {
        if (!obj.Key) continue;
        const parsed = parseKey(obj.Key);

        batch.push({
          key: obj.Key,
          prefix: parsed.prefix,
          filename: parsed.filename,
          depth: parsed.depth,
          size: obj.Size ?? null,
          lastModified: obj.LastModified?.toISOString() ?? null,
        });

        if (batch.length >= BATCH_SIZE) {
          flushBatch();
        }
      }

      continuationToken = response.IsTruncated
        ? response.NextContinuationToken
        : undefined;
    } while (continuationToken);

    flushBatch();
    jsonlStream.end();

    const incompleteUploadCount = await countIncompleteUploads(
      client,
      config.bucket,
    );
    setMeta("incomplete_upload_count", String(incompleteUploadCount));

    const now = new Date().toISOString();
    setMeta("last_sync_at", now);
    setMeta("object_count", String(listed));
    setMeta("bucket", config.bucket);
    setMeta("endpoint", config.endpoint);
    if (config.publicBaseUrl) {
      setMeta("public_base_url", config.publicBaseUrl);
    }

    emit({ type: "phase", phase: "fts" });
    rebuildFts(db);

    emit({ type: "done", listed });
    return listed;
  } catch (err) {
    jsonlStream.end();
    const message = err instanceof Error ? err.message : "Sync failed";
    emit({ type: "error", message });
    throw err;
  }
}

import {
  AbortMultipartUploadCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getKeysUnderPath, removeKeysFromDb, renameKeysInDb } from "../db/queries";
import { getDb, setMeta } from "../db/client";
import { getR2 } from "./client";

export type ProgressEvent =
  | { type: "start"; total: number; path: string; action: string }
  | { type: "progress"; current: number; total: number; key: string }
  | { type: "aborting-uploads"; current: number; total: number }
  | { type: "done"; current: number; total: number; failed: number }
  | { type: "error"; message: string };

const BATCH = 1000;

function validatePath(path: string): void {
  if (!path.trim()) throw new Error("Path is required");
  if (path.includes("..")) throw new Error("Invalid path");
  if (path.startsWith("/")) throw new Error("Path must not start with /");
}

export async function deletePath(
  path: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<{ deleted: number; failed: number }> {
  validatePath(path);
  const db = getDb();
  const keys = getKeysUnderPath(db, path);
  if (keys.length === 0) throw new Error("No objects found for this path");

  const { client, bucket } = await getR2();
  let failed = 0;
  let current = 0;

  onProgress({ type: "start", total: keys.length, path, action: "delete" });

  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    try {
      const result = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
      const errors = result.Errors?.length ?? 0;
      failed += errors;
      const succeeded = batch.length - errors;
      current += succeeded;

      const okKeys =
        errors > 0
          ? batch.filter(
              (k) => !result.Errors?.some((e) => e.Key === k),
            )
          : batch;
      removeKeysFromDb(db, okKeys);

      for (const key of batch) {
        onProgress({
          type: "progress",
          current,
          total: keys.length,
          key,
        });
      }
    } catch (err) {
      failed += batch.length;
      throw err;
    }
  }

  onProgress({ type: "done", current, total: keys.length, failed });
  return { deleted: current, failed };
}

export async function renamePath(
  path: string,
  newPath: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<{ renamed: number; failed: number }> {
  validatePath(path);
  validatePath(newPath);
  if (path === newPath) throw new Error("New path is the same as the current path");

  const db = getDb();
  const keys = getKeysUnderPath(db, path);
  if (keys.length === 0) throw new Error("No objects found for this path");

  const collision = getKeysUnderPath(db, newPath).length;
  if (collision > 0) throw new Error("Target path already has objects");

  const { client, bucket } = await getR2();
  let failed = 0;
  let current = 0;

  onProgress({ type: "start", total: keys.length, path, action: "rename" });

  for (const oldKey of keys) {
    const newKey =
      oldKey === path ? newPath : newPath + oldKey.slice(path.length);

    try {
      await client.send(
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: copySource(bucket, oldKey),
          Key: newKey,
        }),
      );
      await client.send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: oldKey,
        }),
      );
      current++;
      onProgress({
        type: "progress",
        current,
        total: keys.length,
        key: newKey,
      });
    } catch {
      failed++;
      onProgress({
        type: "progress",
        current,
        total: keys.length,
        key: oldKey,
      });
    }
  }

  if (current > 0) {
    renameKeysInDb(db, path, newPath);
  }

  onProgress({ type: "done", current, total: keys.length, failed });
  return { renamed: current, failed };
}

/** CopySource encoding: bucket/key with URL-encoded key */
function copySource(bucket: string, key: string): string {
  return `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

function clearLocalIndex(db: ReturnType<typeof getDb>): void {
  db.exec("DELETE FROM objects");
  db.exec("DELETE FROM objects_fts");
  setMeta("object_count", "0");
  setMeta("incomplete_upload_count", "0");
}

/** Abort every incomplete multipart upload in the bucket (invisible to ListObjectsV2). */
async function abortIncompleteUploads(
  client: Awaited<ReturnType<typeof getR2>>["client"],
  bucket: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<number> {
  const uploads: { Key: string; UploadId: string }[] = [];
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
    for (const u of res.Uploads ?? []) {
      if (u.Key && u.UploadId) uploads.push({ Key: u.Key, UploadId: u.UploadId });
    }
    keyMarker = res.IsTruncated ? res.NextKeyMarker : undefined;
    uploadIdMarker = res.IsTruncated ? res.NextUploadIdMarker : undefined;
  } while (keyMarker);

  for (let i = 0; i < uploads.length; i++) {
    const { Key, UploadId } = uploads[i]!;
    await client.send(
      new AbortMultipartUploadCommand({ Bucket: bucket, Key, UploadId }),
    );
    onProgress({ type: "aborting-uploads", current: i + 1, total: uploads.length });
  }

  return uploads.length;
}

/** Wipe every object in the bucket (list from S3, not the local index). */
export async function emptyBucket(
  onProgress: (e: ProgressEvent) => void,
): Promise<{ deleted: number; failed: number }> {
  const { client, bucket } = await getR2();
  const db = getDb();

  await abortIncompleteUploads(client, bucket, onProgress);

  // First pass: count keys so progress has a real total
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: token,
        MaxKeys: 1000,
      }),
    );
    for (const obj of res.Contents ?? []) {
      if (obj.Key) keys.push(obj.Key);
    }
    token = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (token);

  if (keys.length === 0) {
    clearLocalIndex(db);
    onProgress({ type: "start", total: 0, path: bucket, action: "empty" });
    onProgress({ type: "done", current: 0, total: 0, failed: 0 });
    return { deleted: 0, failed: 0 };
  }

  let failed = 0;
  let current = 0;
  onProgress({ type: "start", total: keys.length, path: bucket, action: "empty" });

  for (let i = 0; i < keys.length; i += BATCH) {
    const batch = keys.slice(i, i + BATCH);
    try {
      const result = await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: {
            Objects: batch.map((Key) => ({ Key })),
            Quiet: true,
          },
        }),
      );
      const errors = result.Errors?.length ?? 0;
      failed += errors;
      current += batch.length - errors;
      onProgress({
        type: "progress",
        current,
        total: keys.length,
        key: batch[batch.length - 1]!,
      });
    } catch (err) {
      failed += batch.length;
      throw err;
    }
  }

  clearLocalIndex(db);
  onProgress({ type: "done", current, total: keys.length, failed });
  return { deleted: current, failed };
}

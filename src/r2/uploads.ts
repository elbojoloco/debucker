import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  ListMultipartUploadsCommand,
  ListPartsCommand,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getR2 } from "./client";

export interface IncompleteUpload {
  key: string;
  uploadId: string;
  initiated: string | null;
  parts: number;
  bytesUploaded: number;
}

const MAX_PARTS_LOOKUP = 50;

/** List every incomplete multipart upload — invisible to ListObjectsV2. */
export async function listIncompleteUploads(): Promise<IncompleteUpload[]> {
  const { client, bucket } = await getR2();

  const raw: { key: string; uploadId: string; initiated: string | null }[] = [];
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
      if (u.Key && u.UploadId) {
        raw.push({
          key: u.Key,
          uploadId: u.UploadId,
          initiated: u.Initiated?.toISOString() ?? null,
        });
      }
    }
    keyMarker = res.IsTruncated ? res.NextKeyMarker : undefined;
    uploadIdMarker = res.IsTruncated ? res.NextUploadIdMarker : undefined;
  } while (keyMarker);

  // ponytail: parts summary needs one ListParts call per upload — fine for the
  // handful this tool expects, skip it past MAX_PARTS_LOOKUP to avoid a stall.
  const results: IncompleteUpload[] = [];
  for (const u of raw) {
    if (results.length >= MAX_PARTS_LOOKUP) {
      results.push({ ...u, parts: -1, bytesUploaded: -1 });
      continue;
    }
    try {
      const parts = await client.send(
        new ListPartsCommand({ Bucket: bucket, Key: u.key, UploadId: u.uploadId }),
      );
      const bytesUploaded = (parts.Parts ?? []).reduce(
        (sum, p) => sum + (p.Size ?? 0),
        0,
      );
      results.push({ ...u, parts: parts.Parts?.length ?? 0, bytesUploaded });
    } catch {
      results.push({ ...u, parts: -1, bytesUploaded: -1 });
    }
  }

  return results;
}

export async function abortUploads(
  items: { key: string; uploadId: string }[],
): Promise<{ aborted: number; failed: { key: string; error: string }[] }> {
  const { client, bucket } = await getR2();
  let aborted = 0;
  const failed: { key: string; error: string }[] = [];

  for (const { key, uploadId } of items) {
    try {
      await client.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
      );
      aborted++;
    } catch (err) {
      failed.push({ key, error: err instanceof Error ? err.message : "Abort failed" });
    }
  }

  return { aborted, failed };
}

/** Single-shot upload for small files — one request, no server-side chunk bookkeeping. */
export async function putObject(
  key: string,
  body: Uint8Array,
  contentType: string | undefined,
): Promise<{ size: number; lastModified: string }> {
  const { client, bucket } = await getR2();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType || undefined,
    }),
  );
  return { size: body.byteLength, lastModified: new Date().toISOString() };
}

/** Large-file path: client slices into parts, we relay each one through UploadPartCommand. */
export async function createMultipartUpload(
  key: string,
  contentType: string | undefined,
): Promise<string> {
  const { client, bucket } = await getR2();
  const res = await client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType || undefined,
    }),
  );
  if (!res.UploadId) throw new Error("R2 did not return an upload id");
  return res.UploadId;
}

export async function uploadPart(
  key: string,
  uploadId: string,
  partNumber: number,
  body: Uint8Array,
): Promise<string> {
  const { client, bucket } = await getR2();
  const res = await client.send(
    new UploadPartCommand({
      Bucket: bucket,
      Key: key,
      UploadId: uploadId,
      PartNumber: partNumber,
      Body: body,
    }),
  );
  if (!res.ETag) throw new Error("R2 did not return an ETag for this part");
  return res.ETag;
}

export async function completeMultipartUpload(
  key: string,
  uploadId: string,
  parts: { partNumber: number; etag: string }[],
  totalSize: number,
): Promise<{ size: number; lastModified: string }> {
  const { client, bucket } = await getR2();
  await client.send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: {
        Parts: parts
          .sort((a, b) => a.partNumber - b.partNumber)
          .map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
      },
    }),
  );
  return { size: totalSize, lastModified: new Date().toISOString() };
}

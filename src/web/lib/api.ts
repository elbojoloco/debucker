/** Same-origin in prod; Vite proxies /api → 3847 in dev. */
const API_BASE = "";

async function fetchApi<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let message = text || `API error: ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: string };
      if (json.error) message = json.error;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export interface Stats {
  objectCount: number;
  uniquePrefixes: number;
  lastSyncAt: string | null;
  bucket: string | null;
  endpoint: string | null;
  publicBaseUrl: string;
  configured: boolean;
  synced: boolean;
  syncStatus: string | null;
  syncListed: number | null;
  incompleteUploadCount: number | null;
}

export interface PatternRow {
  label: string;
  count: number;
  category: string;
}

export interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  childCount: number;
  size: number;
  lastModified: string | null;
}

export interface Settings {
  configured: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  hasSecret: boolean;
  endpoint: string;
  bucket: string;
  publicBaseUrl: string;
  region: string;
  id?: string;
  label?: string;
}

export interface BucketListItem {
  id: string;
  label: string;
  bucket: string;
  endpoint: string;
  configured: boolean;
  active: boolean;
}

export interface SyncStatus {
  running: boolean;
  status: string;
  listed: number;
  phase: string | null;
  error: string | null;
  startedAt: string | null;
  configured: boolean;
}

export interface IncompleteUpload {
  key: string;
  uploadId: string;
  initiated: string | null;
  parts: number;
  bytesUploaded: number;
}

export type SyncEvent =
  | { type: "start"; bucket: string }
  | { type: "progress"; listed: number }
  | { type: "phase"; phase: "listing" | "fts" }
  | { type: "done"; listed: number }
  | { type: "error"; message: string };

export const api = {
  config: () =>
    fetchApi<{ publicBaseUrl: string; configured: boolean }>("/api/config"),
  stats: () => fetchApi<Stats>("/api/stats"),
  patterns: () => fetchApi<PatternRow[]>("/api/patterns"),
  buckets: () => fetchApi<{ buckets: BucketListItem[] }>("/api/buckets"),
  createBucket: (body?: {
    label?: string;
    activate?: boolean;
    accessKeyId?: string;
    secretAccessKey?: string;
    endpoint?: string;
    bucket?: string;
    publicBaseUrl?: string;
  }) =>
    fetchApi<BucketListItem>("/api/buckets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }),
  updateBucket: (
    id: string,
    body: Partial<Settings> & { label?: string },
  ) =>
    fetchApi<Settings & BucketListItem>(`/api/buckets/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  deleteBucket: (id: string) =>
    fetchApi<{ ok: boolean; activeId: string; buckets: BucketListItem[] }>(
      `/api/buckets/${id}`,
      { method: "DELETE" },
    ),
  activateBucket: (id: string) =>
    fetchApi<{ ok: boolean; activeId: string; buckets: BucketListItem[] }>(
      `/api/buckets/${id}/activate`,
      { method: "POST" },
    ),
  bucketSettings: (id: string) =>
    fetchApi<Settings & { id: string; label: string }>(
      `/api/buckets/${id}/settings`,
    ),
  settings: () => fetchApi<Settings>("/api/settings"),
  saveSettings: (body: Partial<Settings>) =>
    fetchApi<Settings>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  testSettings: (body: Partial<Settings>) =>
    fetchApi<{ ok: boolean; message?: string; error?: string }>(
      "/api/settings/test",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    ),
  syncStatus: () => fetchApi<SyncStatus>("/api/sync/status"),
  objects: (opts: {
    q?: string;
    prefix?: string;
    limit?: number;
    offset?: number;
    direct?: boolean;
    skipCount?: boolean;
  }) => {
    const params = new URLSearchParams();
    if (opts.q) params.set("q", opts.q);
    if (opts.prefix) params.set("prefix", opts.prefix);
    if (opts.direct) params.set("direct", "1");
    if (opts.skipCount) params.set("skipCount", "1");
    params.set("limit", String(opts.limit ?? 100));
    params.set("offset", String(opts.offset ?? 0));
    return fetchApi<{
      rows: Record<string, unknown>[];
      total: number;
      hasMore: boolean;
    }>(`/api/objects?${params}`);
  },
  tree: (path = "") =>
    fetchApi<TreeNode[]>(`/api/tree?path=${encodeURIComponent(path)}`),
  uploads: () => fetchApi<{ uploads: IncompleteUpload[] }>("/api/uploads"),
  abortUploads: (uploads: { key: string; uploadId: string }[]) =>
    fetchApi<{ aborted: number; failed: { key: string; error: string }[] }>(
      "/api/uploads/abort",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploads }),
      },
    ),
  multipartCreate: (path: string, contentType: string) =>
    fetchApi<{ key: string; uploadId: string }>("/api/uploads/multipart/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, contentType }),
    }),
  multipartComplete: (
    key: string,
    uploadId: string,
    parts: { partNumber: number; etag: string }[],
    size: number,
  ) =>
    fetchApi<{ key: string; size: number; lastModified: string }>(
      "/api/uploads/multipart/complete",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, uploadId, parts, size }),
      },
    ),
  multipartAbort: (key: string, uploadId: string) =>
    fetchApi<{ aborted: number; failed: { key: string; error: string }[] }>(
      "/api/uploads/multipart/abort",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, uploadId }),
      },
    ),
};

/** XHR (not fetch) so upload progress can be reported. */
export function uploadFile(
  path: string,
  file: File,
  onProgress: (pct: number) => void,
): Promise<{ key: string; size: number; lastModified: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.set("path", path);
    form.set("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/api/uploads/file`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let json: unknown;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        json = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && json) {
        resolve(json as { key: string; size: number; lastModified: string });
      } else {
        const message =
          (json as { error?: string } | null)?.error ||
          `Upload failed (${xhr.status})`;
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed (network error)"));
    xhr.send(form);
  });
}

const PART_SIZE = 16 * 1024 * 1024; // S3/R2 minimum is 5MB; last part may be smaller
const PART_CONCURRENCY = 3;

function uploadPartXhr(
  key: string,
  uploadId: string,
  partNumber: number,
  blob: Blob,
  onLoaded: (bytes: number) => void,
): { promise: Promise<{ partNumber: number; etag: string }>; xhr: XMLHttpRequest } {
  const xhr = new XMLHttpRequest();
  const params = new URLSearchParams({ key, uploadId, partNumber: String(partNumber) });
  const promise = new Promise<{ partNumber: number; etag: string }>((resolve, reject) => {
    xhr.open("PUT", `${API_BASE}/api/uploads/multipart/part?${params}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onLoaded(e.loaded);
    };
    xhr.onload = () => {
      let json: unknown;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        json = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && json) {
        onLoaded(blob.size);
        resolve(json as { partNumber: number; etag: string });
      } else {
        const message =
          (json as { error?: string } | null)?.error || `Part ${partNumber} failed (${xhr.status})`;
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error(`Part ${partNumber} failed (network error)`));
    xhr.onabort = () => reject(new Error("cancelled"));
    xhr.send(blob);
  });
  return { promise, xhr };
}

export interface MultipartUploadHandle {
  promise: Promise<{ key: string; size: number; lastModified: string }>;
  cancel: () => void;
}

/** Large-file path: slices client-side, streams each part through our backend. */
export function uploadFileMultipart(
  path: string,
  file: File,
  onProgress: (pct: number) => void,
): MultipartUploadHandle {
  const inFlight = new Set<XMLHttpRequest>();
  let cancelled = false;
  let uploadCtx: { key: string; uploadId: string } | null = null;

  const cancel = () => {
    cancelled = true;
    for (const xhr of inFlight) xhr.abort();
    if (uploadCtx) void api.multipartAbort(uploadCtx.key, uploadCtx.uploadId).catch(() => {});
  };

  const promise = (async () => {
    const { key, uploadId } = await api.multipartCreate(path, file.type);
    uploadCtx = { key, uploadId };
    if (cancelled) throw new Error("cancelled");

    const totalParts = Math.ceil(file.size / PART_SIZE);
    const loadedByPart = new Array<number>(totalParts).fill(0);
    const reportProgress = () => {
      const loaded = loadedByPart.reduce((a, b) => a + b, 0);
      onProgress(Math.round((loaded / file.size) * 100));
    };

    const results: { partNumber: number; etag: string }[] = [];
    let nextPart = 0;

    const worker = async () => {
      while (true) {
        const partIndex = nextPart++;
        if (partIndex >= totalParts) return;
        if (cancelled) throw new Error("cancelled");

        const partNumber = partIndex + 1;
        const start = partIndex * PART_SIZE;
        const blob = file.slice(start, Math.min(start + PART_SIZE, file.size));

        const { promise: partPromise, xhr } = uploadPartXhr(
          key,
          uploadId,
          partNumber,
          blob,
          (bytes) => {
            loadedByPart[partIndex] = bytes;
            reportProgress();
          },
        );
        inFlight.add(xhr);
        try {
          results.push(await partPromise);
        } finally {
          inFlight.delete(xhr);
        }
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(PART_CONCURRENCY, totalParts) }, () => worker()),
    );

    if (cancelled) throw new Error("cancelled");
    return api.multipartComplete(key, uploadId, results, file.size);
  })();

  return { promise, cancel };
}

function parseSseBuffer(
  buffer: string,
  onEvent: (event: SyncEvent) => void,
  flush = false,
): string {
  const parts = buffer.split("\n\n");
  const rest = flush ? "" : (parts.pop() ?? "");

  for (const part of parts) {
    const dataLine = part.split("\n").find((l) => l.startsWith("data:"));
    if (!dataLine) continue;
    const json = dataLine.slice(5).trim();
    if (!json) continue;
    try {
      onEvent(JSON.parse(json) as SyncEvent);
    } catch {
      /* skip malformed chunk */
    }
  }

  return flush ? "" : rest;
}

export async function runSyncStream(
  onEvent: (event: SyncEvent) => void,
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/sync`, { method: "POST" });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Sync failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = parseSseBuffer(buffer, onEvent);
  }

  buffer += decoder.decode();
  parseSseBuffer(buffer, onEvent, true);
}

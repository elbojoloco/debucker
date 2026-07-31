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
};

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

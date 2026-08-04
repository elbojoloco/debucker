import type { Database } from "bun:sqlite";
import { getConfigPublic } from "./config";
import { searchKeysWithFts } from "./fts";
import { getExtension, parseKey } from "./parse-key";

export interface Stats {
  objectCount: number;
  uniquePrefixes: number;
  lastSyncAt: string | null;
  bucket: string | null;
  endpoint: string | null;
  publicBaseUrl: string;
  configured: boolean;
  syncStatus: string | null;
  syncListed: number | null;
  incompleteUploadCount: number | null;
}

export function getStats(db: Database): Stats {
  const objectCount = (
    db.prepare("SELECT COUNT(*) as c FROM objects").get() as { c: number }
  ).c;

  const uniquePrefixes = (
    db.prepare("SELECT COUNT(DISTINCT prefix) as c FROM objects").get() as {
      c: number;
    }
  ).c;

  const meta = (key: string) => {
    const row = db
      .prepare("SELECT value FROM sync_meta WHERE key = ?")
      .get(key) as { value: string } | null;
    return row?.value ?? null;
  };

  const cfg = getConfigPublic(db);
  const listedRaw = meta("sync_listed");
  const syncListed = listedRaw ? parseInt(listedRaw, 10) : null;
  const uploadsRaw = meta("incomplete_upload_count");
  const incompleteUploadCount = uploadsRaw ? parseInt(uploadsRaw, 10) : null;

  return {
    objectCount,
    uniquePrefixes,
    lastSyncAt: meta("last_sync_at"),
    bucket: meta("bucket") ?? cfg.bucket ?? null,
    endpoint: meta("endpoint") ?? cfg.endpoint ?? null,
    publicBaseUrl: meta("public_base_url") ?? cfg.publicBaseUrl ?? "",
    configured: cfg.configured,
    syncStatus: meta("sync_status"),
    syncListed: Number.isFinite(syncListed) ? syncListed : null,
    incompleteUploadCount: Number.isFinite(incompleteUploadCount)
      ? incompleteUploadCount
      : null,
  };
}

export interface PatternRow {
  label: string;
  count: number;
  category: string;
}

export function getPatterns(db: Database): PatternRow[] {
  const patterns: PatternRow[] = [];

  const depthRows = db
    .prepare(
      `SELECT depth, COUNT(*) as count FROM objects
       GROUP BY depth ORDER BY count DESC`,
    )
    .all() as { depth: number; count: number }[];

  for (const r of depthRows) {
    patterns.push({
      label: `depth ${r.depth}`,
      count: r.count,
      category: "depth",
    });
  }

  const extRows = db
    .prepare(
      `SELECT filename FROM objects WHERE filename IS NOT NULL LIMIT 50000`,
    )
    .all() as { filename: string }[];

  const extCounts = new Map<string, number>();
  for (const { filename } of extRows) {
    const ext = getExtension(filename);
    extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
  }

  const sorted = [...extCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 24);

  for (const [label, count] of sorted) {
    patterns.push({ label, count, category: "extension" });
  }

  return patterns;
}

export function getObjects(
  db: Database,
  opts: {
    prefix?: string;
    q?: string;
    limit: number;
    offset: number;
    direct?: boolean;
    skipCount?: boolean;
  },
): { rows: Array<Record<string, unknown>>; total: number; hasMore: boolean } {
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (opts.prefix) {
    if (opts.direct) {
      // Direct children under prefix/, plus the exact key (root-level files)
      conditions.push(
        "(key LIKE ? AND key NOT LIKE ?) OR key = ?",
      );
      params.push(`${opts.prefix}/%`, `${opts.prefix}/%/%`, opts.prefix);
    } else {
      conditions.push("(key = ? OR key LIKE ?)");
      params.push(opts.prefix, `${opts.prefix}/%`);
    }
  }

  if (opts.q) {
    const { keys, hasMore } = searchKeysWithFts(
      db,
      opts.q,
      opts.limit,
      opts.offset,
    );
    if (keys.length === 0) {
      return { rows: [], total: 0, hasMore: false };
    }
    const placeholders = keys.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT key, prefix, filename, depth, size, last_modified
         FROM objects WHERE key IN (${placeholders}) ORDER BY key`,
      )
      .all(...keys) as Array<Record<string, unknown>>;

    return {
      rows,
      total: opts.offset + rows.length + (hasMore ? 1 : 0),
      hasMore,
    };
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const fetchLimit = opts.limit + 1;

  const rows = db
    .prepare(
      `SELECT key, prefix, filename, depth, size, last_modified
       FROM objects ${where} ORDER BY key LIMIT ? OFFSET ?`,
    )
    .all(...params, fetchLimit, opts.offset) as Array<Record<string, unknown>>;

  const hasMore = rows.length > opts.limit;
  const slice = hasMore ? rows.slice(0, opts.limit) : rows;

  let total: number;
  if (opts.skipCount) {
    total = opts.offset + slice.length + (hasMore ? 1 : 0);
  } else {
    total = (
      db.prepare(`SELECT COUNT(*) as c FROM objects ${where}`).get(
        ...params,
      ) as { c: number }
    ).c;
  }

  return { rows: slice, total, hasMore };
}

export interface TreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  childCount: number;
  size: number;
  lastModified: string | null;
}

function getDirectChildNodes(
  db: Database,
  parentPath: string,
  limit = 500,
): TreeNode[] {
  // Group ALL keys under parent/ by next path segment.
  // (Don't filter with NOT LIKE parent/%/% — that drops folders that only contain subdirs.)
  const parentPrefix = `${parentPath}/`;
  const startPos = parentPrefix.length + 1;
  const likePat = `${parentPrefix}%`;

  const rows = db
    .prepare(
      `SELECT
        CASE
          WHEN instr(substr(key, ?), '/') > 0
          THEN substr(substr(key, ?), 1, instr(substr(key, ?), '/') - 1)
          ELSE substr(key, ?)
        END AS segment,
        COUNT(*) AS child_count,
        MAX(CASE WHEN instr(substr(key, ?), '/') > 0 THEN 1 ELSE 0 END) AS has_subfolder,
        COALESCE(SUM(size), 0) AS total_size,
        MAX(last_modified) AS last_modified
       FROM objects
       WHERE key LIKE ?
       GROUP BY segment
       ORDER BY child_count DESC, segment ASC
       LIMIT ?`,
    )
    .all(startPos, startPos, startPos, startPos, startPos, likePat, limit) as Array<{
    segment: string;
    child_count: number;
    has_subfolder: number;
    total_size: number;
    last_modified: string | null;
  }>;

  return rows.map((r) => {
    const path = `${parentPath}/${r.segment}`;
    return {
      name: r.segment,
      path,
      isFolder: r.has_subfolder === 1 || r.child_count > 1,
      childCount: r.child_count,
      size: r.total_size,
      lastModified: r.last_modified,
    };
  });
}

export function getTreeChildren(db: Database, parentPath: string): TreeNode[] {
  if (parentPath) {
    return getDirectChildNodes(db, parentPath, 500);
  }

  const rows = db
    .prepare(
      `SELECT
        CASE
          WHEN instr(key, '/') > 0 THEN substr(key, 1, instr(key, '/') - 1)
          ELSE key
        END AS segment,
        COUNT(*) AS child_count,
        MAX(CASE WHEN instr(key, '/') > 0 THEN 1 ELSE 0 END) AS has_subfolder,
        COALESCE(SUM(size), 0) AS total_size,
        MAX(last_modified) AS last_modified
       FROM objects
       GROUP BY segment
       ORDER BY child_count DESC, segment ASC
       LIMIT 500`,
    )
    .all() as Array<{
    segment: string;
    child_count: number;
    has_subfolder: number;
    total_size: number;
    last_modified: string | null;
  }>;

  return rows.map((r) => ({
    name: r.segment,
    path: r.segment,
    isFolder: r.has_subfolder === 1 || r.child_count > 1,
    childCount: r.child_count,
    size: r.total_size,
    lastModified: r.last_modified,
  }));
}

export interface PathScope {
  path: string;
  isFolder: boolean;
  objectCount: number;
  sampleKeys: string[];
}

export function getKeysUnderPath(db: Database, path: string): string[] {
  const rows = db
    .prepare(
      `SELECT key FROM objects
       WHERE key = ? OR key LIKE ?
       ORDER BY key`,
    )
    .all(path, `${path}/%`) as { key: string }[];
  return rows.map((r) => r.key);
}

export function getPathScope(db: Database, path: string): PathScope {
  const keys = getKeysUnderPath(db, path);
  const isFolder = keys.some((k) => k !== path && k.startsWith(`${path}/`));
  return {
    path,
    isFolder,
    objectCount: keys.length,
    sampleKeys: keys.slice(0, 8),
  };
}

/** Insert a single newly-uploaded object without a full re-sync. */
export function addKeyToDb(
  db: Database,
  key: string,
  size: number,
  lastModified: string,
): void {
  const parsed = parseKey(key);
  db.prepare(
    `INSERT INTO objects (key, prefix, filename, depth, size, last_modified)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET size = excluded.size, last_modified = excluded.last_modified`,
  ).run(parsed.key, parsed.prefix, parsed.filename, parsed.depth, size, lastModified);
  try {
    db.prepare(
      `INSERT INTO objects_fts(key) SELECT ? WHERE NOT EXISTS (SELECT 1 FROM objects_fts WHERE key = ?)`,
    ).run(key, key);
  } catch {
    /* fts table may not exist yet */
  }
}

export function removeKeysFromDb(db: Database, keys: string[]): void {
  if (keys.length === 0) return;
  const del = db.prepare("DELETE FROM objects WHERE key = ?");
  const delFts = db.prepare("DELETE FROM objects_fts WHERE key = ?");
  db.transaction(() => {
    for (const key of keys) {
      del.run(key);
      try {
        delFts.run(key);
      } catch {
        /* fts row may be missing */
      }
    }
  })();
}

export function renameKeysInDb(
  db: Database,
  oldPath: string,
  newPath: string,
): number {
  const keys = getKeysUnderPath(db, oldPath);
  if (keys.length === 0) return 0;

  const update = db.prepare(
    `UPDATE objects SET
      key = ?,
      prefix = ?,
      filename = ?,
      depth = ?
     WHERE key = ?`,
  );
  const delFts = db.prepare("DELETE FROM objects_fts WHERE key = ?");
  const insFts = db.prepare("INSERT INTO objects_fts(key) VALUES (?)");

  db.transaction(() => {
    for (const oldKey of keys) {
      const newKey =
        oldKey === oldPath
          ? newPath
          : newKeyReplacePrefix(oldKey, oldPath, newPath);
      const parsed = parseKey(newKey);
      update.run(
        newKey,
        parsed.prefix,
        parsed.filename,
        parsed.depth,
        oldKey,
      );
      try {
        delFts.run(oldKey);
        insFts.run(newKey);
      } catch {
        /* ignore fts errors */
      }
    }
  })();

  return keys.length;
}

function newKeyReplacePrefix(
  key: string,
  oldPrefix: string,
  newPrefix: string,
): string {
  if (key === oldPrefix) return newPrefix;
  return newPrefix + key.slice(oldPrefix.length);
}

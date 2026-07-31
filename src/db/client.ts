import { Database } from "bun:sqlite";
import { mkdirSync } from "fs";
import {
  bucketDbPath,
  bucketPathsJsonl,
  DATA_DIR,
  ensureBucketLayout,
  getActiveBucketId,
  setActiveBucketId,
} from "./buckets";
import { ftsNeedsRebuild, rebuildFts } from "./fts";
import { migrateLegacySchema } from "./migrate";
import { SCHEMA } from "./schema";

export { DATA_DIR };

let dbInstance: Database | null = null;
let openBucketId: string | null = null;

export function getDbPath(): string {
  return bucketDbPath(getActiveBucketId());
}

export function getPathsJsonl(): string {
  return bucketPathsJsonl(getActiveBucketId());
}

export function getDb(): Database {
  const activeId = ensureBucketLayout();
  if (dbInstance && openBucketId === activeId) {
    return dbInstance;
  }
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    openBucketId = null;
  }

  mkdirSync(DATA_DIR, { recursive: true });
  const path = bucketDbPath(activeId);
  dbInstance = new Database(path, { create: true });
  openBucketId = activeId;
  dbInstance.exec(SCHEMA);
  migrateLegacySchema(dbInstance);
  if (ftsNeedsRebuild(dbInstance)) {
    console.log("Building search index (FTS)…");
    rebuildFts(dbInstance);
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    openBucketId = null;
  }
}

/** Switch active bucket: update registry, close current DB handle. */
export function switchDb(id: string): void {
  setActiveBucketId(id);
  closeDb();
}

export function setMeta(key: string, value: string): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, value);
}

export function getMeta(key: string): string | null {
  const row = getDb()
    .prepare("SELECT value FROM sync_meta WHERE key = ?")
    .get(key) as { value: string } | null;
  return row?.value ?? null;
}

export function deleteMeta(key: string): void {
  getDb().prepare("DELETE FROM sync_meta WHERE key = ?").run(key);
}

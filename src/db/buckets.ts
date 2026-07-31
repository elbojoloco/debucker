import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "fs";
import { join } from "path";
import { Database } from "bun:sqlite";
import { getConfigPublic, saveConfig, type S3Config } from "./config";
import { migrateLegacySchema } from "./migrate";
import { SCHEMA } from "./schema";

const PROJECT_ROOT = join(import.meta.dir, "../..");
export const DATA_DIR = join(PROJECT_ROOT, "data");

const REGISTRY_PATH = () => join(DATA_DIR, "buckets.json");
const BUCKETS_DIR = () => join(DATA_DIR, "buckets");
const LEGACY_DB = () => join(DATA_DIR, "bucket.db");
const LEGACY_JSONL = () => join(DATA_DIR, "paths.jsonl");

export interface BucketMeta {
  id: string;
  label: string;
}

export interface BucketRegistry {
  activeId: string;
  buckets: BucketMeta[];
}

export interface BucketListItem {
  id: string;
  label: string;
  bucket: string;
  endpoint: string;
  configured: boolean;
  active: boolean;
}

function newId(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 12);
}

export function bucketDir(id: string): string {
  return join(BUCKETS_DIR(), id);
}

export function bucketDbPath(id: string): string {
  return join(bucketDir(id), "bucket.db");
}

export function bucketPathsJsonl(id: string): string {
  return join(bucketDir(id), "paths.jsonl");
}

function writeRegistry(reg: BucketRegistry): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(REGISTRY_PATH(), JSON.stringify(reg, null, 2) + "\n");
}

function readRegistryRaw(): BucketRegistry | null {
  const path = REGISTRY_PATH();
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as BucketRegistry;
  } catch {
    return null;
  }
}

/** Open a bucket DB briefly (does not touch the process-wide active handle). */
export function openBucketDb(id: string): Database {
  mkdirSync(bucketDir(id), { recursive: true });
  const db = new Database(bucketDbPath(id), { create: true });
  db.exec(SCHEMA);
  migrateLegacySchema(db);
  return db;
}

function labelFromDb(db: Database, fallback: string): string {
  const row = db
    .prepare("SELECT value FROM app_config WHERE key = 'bucket'")
    .get() as { value: string } | null;
  const name = row?.value?.trim();
  return name || fallback;
}

/**
 * Ensure multi-bucket layout exists. Migrates legacy data/bucket.db once.
 * Returns the active bucket id.
 */
export function ensureBucketLayout(): string {
  mkdirSync(DATA_DIR, { recursive: true });
  mkdirSync(BUCKETS_DIR(), { recursive: true });

  let reg = readRegistryRaw();

  if (!reg || reg.buckets.length === 0) {
    const id = newId();
    mkdirSync(bucketDir(id), { recursive: true });

    if (existsSync(LEGACY_DB())) {
      // Move WAL sidecars with the db — renaming only .db can drop uncheckpointed pages.
      renameSync(LEGACY_DB(), bucketDbPath(id));
      for (const suffix of ["-wal", "-shm"] as const) {
        const src = LEGACY_DB() + suffix;
        if (existsSync(src)) renameSync(src, bucketDbPath(id) + suffix);
      }
      if (existsSync(LEGACY_JSONL())) {
        renameSync(LEGACY_JSONL(), bucketPathsJsonl(id));
      }
      const db = openBucketDb(id);
      const label = labelFromDb(db, "Default");
      db.close();
      reg = { activeId: id, buckets: [{ id, label }] };
    } else {
      const db = openBucketDb(id);
      db.close();
      reg = { activeId: id, buckets: [{ id, label: "Default" }] };
    }
    writeRegistry(reg);
    return reg.activeId;
  }

  // Drop registry entries whose dirs vanished; ensure active is valid.
  const existing = reg.buckets.filter((b) => existsSync(bucketDbPath(b.id)));
  if (existing.length === 0) {
    const id = newId();
    const db = openBucketDb(id);
    db.close();
    reg = { activeId: id, buckets: [{ id, label: "Default" }] };
    writeRegistry(reg);
    return reg.activeId;
  }

  if (existing.length !== reg.buckets.length) {
    reg = { ...reg, buckets: existing };
  }
  if (!existing.some((b) => b.id === reg!.activeId)) {
    reg = { ...reg, activeId: existing[0]!.id };
  }
  writeRegistry(reg);
  return reg.activeId;
}

export function getRegistry(): BucketRegistry {
  ensureBucketLayout();
  return readRegistryRaw()!;
}

export function getActiveBucketId(): string {
  return getRegistry().activeId;
}

export function listBuckets(): BucketListItem[] {
  const reg = getRegistry();
  return reg.buckets.map((meta) => {
    const db = openBucketDb(meta.id);
    try {
      const pub = getConfigPublic(db);
      return {
        id: meta.id,
        label: meta.label,
        bucket: pub.bucket,
        endpoint: pub.endpoint,
        configured: pub.configured,
        active: meta.id === reg.activeId,
      };
    } finally {
      db.close();
    }
  });
}

export function createBucket(input?: {
  label?: string;
  activate?: boolean;
  credentials?: Partial<S3Config> & { secretAccessKey?: string };
}): BucketListItem {
  const reg = getRegistry();
  const id = newId();
  const label = input?.label?.trim() || "New bucket";
  const db = openBucketDb(id);
  try {
    if (input?.credentials) {
      saveConfig(input.credentials, db);
    }
  } finally {
    db.close();
  }

  reg.buckets.push({ id, label });
  if (input?.activate !== false) {
    reg.activeId = id;
  }
  writeRegistry(reg);

  return listBuckets().find((b) => b.id === id)!;
}

export function updateBucketMeta(
  id: string,
  patch: { label?: string },
): BucketMeta {
  const reg = getRegistry();
  const meta = reg.buckets.find((b) => b.id === id);
  if (!meta) throw new Error(`Bucket not found: ${id}`);
  if (patch.label !== undefined) {
    meta.label = patch.label.trim() || meta.label;
  }
  writeRegistry(reg);
  return meta;
}

export function setActiveBucketId(id: string): void {
  const reg = getRegistry();
  if (!reg.buckets.some((b) => b.id === id)) {
    throw new Error(`Bucket not found: ${id}`);
  }
  reg.activeId = id;
  writeRegistry(reg);
}

export function deleteBucket(id: string): { activeId: string } {
  const reg = getRegistry();
  if (reg.buckets.length <= 1) {
    throw new Error("Cannot delete the last bucket");
  }
  if (!reg.buckets.some((b) => b.id === id)) {
    throw new Error(`Bucket not found: ${id}`);
  }

  reg.buckets = reg.buckets.filter((b) => b.id !== id);
  if (reg.activeId === id) {
    reg.activeId = reg.buckets[0]!.id;
  }
  writeRegistry(reg);

  rmSync(bucketDir(id), { recursive: true, force: true });
  return { activeId: reg.activeId };
}

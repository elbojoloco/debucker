/**
 * Self-check: migrate layout, create two buckets, switch, assert config/paths differ.
 * Run: bun run scripts/check-multi-bucket.ts
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { Database } from "bun:sqlite";

const ROOT = join(import.meta.dir, "..");
const REAL_DATA = join(ROOT, "data");
const BACKUP = join(ROOT, "data.bak-multi-bucket-check");

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function restoreBackup(): void {
  if (!existsSync(BACKUP)) return;
  rmSync(REAL_DATA, { recursive: true, force: true });
  renameSync(BACKUP, REAL_DATA);
}

async function main() {
  if (existsSync(BACKUP)) {
    throw new Error(`Remove leftover ${BACKUP} before running this check`);
  }

  const hadData = existsSync(REAL_DATA);
  if (hadData) renameSync(REAL_DATA, BACKUP);
  mkdirSync(REAL_DATA, { recursive: true });

  let closeDb: (() => void) | null = null;

  try {
    const legacyDb = join(REAL_DATA, "bucket.db");
    const db = new Database(legacyDb, { create: true });
    db.exec(`
      CREATE TABLE app_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE objects (
        key TEXT PRIMARY KEY, prefix TEXT NOT NULL, filename TEXT,
        depth INTEGER NOT NULL, size INTEGER, last_modified TEXT
      );
      CREATE TABLE sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const upsert = db.prepare(
      `INSERT INTO app_config (key, value) VALUES (?, ?)`,
    );
    upsert.run("bucket", "legacy-bucket");
    upsert.run("access_key_id", "AKIA_TEST");
    upsert.run("secret_access_key", "secret");
    upsert.run("endpoint", "https://example.com");
    db.close();
    writeFileSync(join(REAL_DATA, "paths.jsonl"), '{"key":"a"}\n');

    const client = await import("../src/db/client");
    closeDb = () => client.closeDb();
    const { getDb, getDbPath, getPathsJsonl, switchDb } = client;
    const { createBucket, listBuckets, getActiveBucketId } = await import(
      "../src/db/buckets"
    );
    const { requireConfig } = await import("../src/db/config");

    getDb();
    assert(existsSync(join(REAL_DATA, "buckets.json")), "registry missing");
    assert(!existsSync(legacyDb), "legacy db should have been moved");
    const migratedPath = getDbPath();
    assert(migratedPath.includes("/buckets/"), `bad path: ${migratedPath}`);
    assert(requireConfig().bucket === "legacy-bucket", "legacy config lost");

    const firstId = getActiveBucketId();
    const second = createBucket({
      label: "Second",
      activate: false,
      credentials: {
        accessKeyId: "AKIA_SECOND",
        secretAccessKey: "secret2",
        endpoint: "https://second.example.com",
        bucket: "second-bucket",
        publicBaseUrl: "",
      },
    });
    assert(second.id !== firstId, "second id should differ");
    assert(getActiveBucketId() === firstId, "activate:false should keep active");

    switchDb(second.id);
    getDb();
    assert(requireConfig().bucket === "second-bucket", "config should be second");
    assert(getDbPath() !== migratedPath, "db path should change after switch");
    assert(
      getPathsJsonl().includes(second.id),
      "paths.jsonl should be under second id",
    );

    switchDb(firstId);
    getDb();
    assert(requireConfig().bucket === "legacy-bucket", "switch back failed");

    const listed = listBuckets();
    assert(listed.length === 2, `expected 2 buckets, got ${listed.length}`);
    assert(
      listed.some((b) => b.active && b.id === firstId),
      "first should be active in list",
    );

    console.log("ok: multi-bucket migrate + switch");
  } finally {
    closeDb?.();
    rmSync(REAL_DATA, { recursive: true, force: true });
    if (hadData) restoreBackup();
  }
}

main().catch((err) => {
  console.error(err);
  try {
    restoreBackup();
  } catch {
    /* ignore */
  }
  process.exit(1);
});

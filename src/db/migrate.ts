import { readFileSync, existsSync } from "fs";
import { join } from "path";
import type { Database } from "bun:sqlite";
import { rebuildFts } from "./fts";

const PROJECT_ROOT = join(import.meta.dir, "../..");

function tableExists(db: Database, name: string): boolean {
  const row = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
    )
    .get(name);
  return !!row;
}

function columnExists(db: Database, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as {
    name: string;
  }[];
  return cols.some((c) => c.name === column);
}

/** Migrate legacy media-ID schema and sync_meta credentials into app_config. */
export function migrateLegacySchema(db: Database): void {
  if (!tableExists(db, "app_config")) {
    db.exec(`
      CREATE TABLE app_config (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  let cfgCount = (
    db.prepare("SELECT COUNT(*) as c FROM app_config").get() as { c: number }
  ).c;

  if (cfgCount === 0) {
    const envPath = join(PROJECT_ROOT, ".env");
    if (existsSync(envPath)) {
      const vars: Record<string, string> = {};
      for (const line of readFileSync(envPath, "utf-8").split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq === -1) continue;
        vars[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
      }
      const upsertEnv = db.prepare(
        `INSERT INTO app_config (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO NOTHING`,
      );
      const map: [string, string | undefined][] = [
        ["access_key_id", vars.R2_ACCESS_KEY_ID],
        ["secret_access_key", vars.R2_SECRET_ACCESS_KEY],
        ["endpoint", vars.R2_ENDPOINT],
        ["bucket", vars.R2_BUCKET],
        ["public_base_url", vars.R2_PUBLIC_BASE_URL?.replace(/\/$/, "")],
      ];
      for (const [k, v] of map) {
        if (v) upsertEnv.run(k, v);
      }
      cfgCount = (
        db.prepare("SELECT COUNT(*) as c FROM app_config").get() as {
          c: number;
        }
      ).c;
    }
  }

  if (cfgCount === 0 && tableExists(db, "sync_meta")) {
    const legacyKeys = [
      ["access_key_id", "r2_access_key_id"],
      ["secret_access_key", "r2_secret_access_key"],
      ["endpoint", "endpoint"],
      ["bucket", "bucket"],
      ["public_base_url", "public_base_url"],
    ] as const;

    const upsert = db.prepare(
      `INSERT INTO app_config (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO NOTHING`,
    );

    for (const [newKey, metaKey] of legacyKeys) {
      const row = db
        .prepare("SELECT value FROM sync_meta WHERE key = ?")
        .get(metaKey) as { value: string } | null;
      if (row?.value) upsert.run(newKey, row.value);
    }
  }

  if (!tableExists(db, "objects")) return;

  const needsObjectsMigration =
    columnExists(db, "objects", "prefix_id") ||
    columnExists(db, "objects", "is_expected_prefix");

  if (needsObjectsMigration) {
    db.exec(`
      CREATE TABLE objects_new (
        key TEXT PRIMARY KEY,
        prefix TEXT NOT NULL,
        filename TEXT,
        depth INTEGER NOT NULL,
        size INTEGER,
        last_modified TEXT
      );
      INSERT INTO objects_new (key, prefix, filename, depth, size, last_modified)
      SELECT key, prefix, filename, depth, size, last_modified FROM objects;
      DROP TABLE objects;
      ALTER TABLE objects_new RENAME TO objects;
      CREATE INDEX IF NOT EXISTS idx_objects_prefix ON objects(prefix);
      CREATE INDEX IF NOT EXISTS idx_objects_depth ON objects(depth);
    `);
    console.log("Migrated objects table to general-purpose schema.");
    rebuildFts(db);
  }

  if (tableExists(db, "expected_ids")) {
    db.exec("DROP TABLE IF EXISTS expected_ids");
  }
}

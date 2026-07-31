import type { Database } from "bun:sqlite";
import { getDb } from "./client";

export interface S3Config {
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  bucket: string;
  publicBaseUrl: string;
  /** Empty → "auto" (R2). Hetzner wants fsn1 / nbg1 / hel1. */
  region: string;
}

export interface S3ConfigPublic {
  configured: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  hasSecret: boolean;
  endpoint: string;
  bucket: string;
  publicBaseUrl: string;
  region: string;
}

const KEYS = [
  "access_key_id",
  "secret_access_key",
  "endpoint",
  "bucket",
  "public_base_url",
  "region",
] as const;

const SECRET_MASK = "••••••••••••••••";

function readAll(db: Database): Record<string, string> {
  const rows = db
    .prepare("SELECT key, value FROM app_config")
    .all() as { key: string; value: string }[];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export function getConfigPublic(db?: Database): S3ConfigPublic {
  const d = db ?? getDb();
  const cfg = readAll(d);
  const hasSecret = !!cfg.secret_access_key;

  return {
    configured: !!(
      cfg.access_key_id &&
      hasSecret &&
      cfg.endpoint &&
      cfg.bucket
    ),
    accessKeyId: cfg.access_key_id ?? "",
    secretAccessKey: hasSecret ? SECRET_MASK : "",
    hasSecret,
    endpoint: cfg.endpoint ?? "",
    bucket: cfg.bucket ?? "",
    publicBaseUrl: cfg.public_base_url ?? "",
    region: cfg.region ?? "",
  };
}

export function getConfig(db?: Database): S3Config | null {
  const d = db ?? getDb();
  const cfg = readAll(d);
  if (
    !cfg.access_key_id ||
    !cfg.secret_access_key ||
    !cfg.endpoint ||
    !cfg.bucket
  ) {
    return null;
  }

  return {
    accessKeyId: cfg.access_key_id,
    secretAccessKey: cfg.secret_access_key,
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    publicBaseUrl: (cfg.public_base_url ?? "").replace(/\/$/, ""),
    region: (cfg.region ?? "").trim() || "auto",
  };
}

export function requireConfig(db?: Database): S3Config {
  const cfg = getConfig(db);
  if (!cfg) {
    throw new Error(
      "S3 is not configured. Open Settings and save your bucket credentials.",
    );
  }
  return cfg;
}

export function saveConfig(
  input: Partial<S3Config> & { secretAccessKey?: string },
  db?: Database,
): S3ConfigPublic {
  const d = db ?? getDb();
  const existing = readAll(d);

  const secret =
    input.secretAccessKey &&
    input.secretAccessKey !== SECRET_MASK &&
    input.secretAccessKey.trim() !== ""
      ? input.secretAccessKey
      : existing.secret_access_key;

  const values: Record<string, string> = {
    access_key_id: input.accessKeyId?.trim() ?? existing.access_key_id ?? "",
    secret_access_key: secret ?? "",
    endpoint: input.endpoint?.trim() ?? existing.endpoint ?? "",
    bucket: input.bucket?.trim() ?? existing.bucket ?? "",
    public_base_url: (input.publicBaseUrl ?? existing.public_base_url ?? "")
      .trim()
      .replace(/\/$/, ""),
    region: input.region?.trim() ?? existing.region ?? "",
  };

  const upsert = d.prepare(
    `INSERT INTO app_config (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );

  d.transaction(() => {
    for (const key of KEYS) {
      upsert.run(key, values[key] ?? "");
    }
  })();

  return getConfigPublic(d);
}

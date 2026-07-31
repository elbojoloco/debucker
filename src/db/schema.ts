export const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS objects (
  key TEXT PRIMARY KEY,
  prefix TEXT NOT NULL,
  filename TEXT,
  depth INTEGER NOT NULL,
  size INTEGER,
  last_modified TEXT
);

CREATE INDEX IF NOT EXISTS idx_objects_prefix ON objects(prefix);
CREATE INDEX IF NOT EXISTS idx_objects_depth ON objects(depth);

CREATE TABLE IF NOT EXISTS sync_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

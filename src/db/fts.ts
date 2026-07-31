import type { Database } from "bun:sqlite";

const FTS_DDL = `
CREATE VIRTUAL TABLE IF NOT EXISTS objects_fts USING fts5(
  key,
  tokenize='unicode61'
);
`;

/** Build FTS5 MATCH string (prefix match per path segment). */
export function toFtsMatch(q: string): string {
  const tokens = q
    .trim()
    .split(/[/\s]+/)
    .filter(Boolean)
    .map((t) => t.replace(/"/g, '""').replace(/[*]/g, ""));

  if (tokens.length === 0) return "";

  return tokens.map((t) => `"${t}"*`).join(" AND ");
}

export function ensureFtsSchema(db: Database): void {
  db.exec(FTS_DDL);
}

export function rebuildFts(db: Database): void {
  ensureFtsSchema(db);
  const count = (
    db.prepare("SELECT COUNT(*) as c FROM objects").get() as { c: number }
  ).c;
  if (count === 0) return;

  db.exec("DROP TABLE IF EXISTS objects_fts");
  db.exec(FTS_DDL);

  db.exec("BEGIN");
  try {
    const insert = db.prepare("INSERT INTO objects_fts(key) VALUES (?)");
    const keys = db.prepare("SELECT key FROM objects").all() as { key: string }[];
    for (const { key } of keys) {
      insert.run(key);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function ftsNeedsRebuild(db: Database): boolean {
  ensureFtsSchema(db);
  const ftsCount = (
    db.prepare("SELECT COUNT(*) as c FROM objects_fts").get() as { c: number }
  ).c;
  const objectCount = (
    db.prepare("SELECT COUNT(*) as c FROM objects").get() as { c: number }
  ).c;
  return objectCount > 0 && ftsCount === 0;
}

export function searchKeysWithFts(
  db: Database,
  q: string,
  limit: number,
  offset: number,
): { keys: string[]; hasMore: boolean } {
  const match = toFtsMatch(q);
  if (!match) return { keys: [], hasMore: false };

  ensureFtsSchema(db);
  if (ftsNeedsRebuild(db)) rebuildFts(db);

  const fetchLimit = limit + 1;
  const rows = db
    .prepare(
      `SELECT key FROM objects_fts WHERE objects_fts MATCH ? ORDER BY key LIMIT ? OFFSET ?`,
    )
    .all(match, fetchLimit, offset) as { key: string }[];

  const hasMore = rows.length > limit;
  return {
    keys: (hasMore ? rows.slice(0, limit) : rows).map((r) => r.key),
    hasMore,
  };
}

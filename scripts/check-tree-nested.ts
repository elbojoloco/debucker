/**
 * Self-check: tree children for a folder that only has nested keys.
 * Run: bun run scripts/check-tree-nested.ts
 */
import { Database } from "bun:sqlite";
import { getTreeChildren } from "../src/db/queries";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const db = new Database(":memory:");
db.exec(`
  CREATE TABLE objects (
    key TEXT PRIMARY KEY,
    prefix TEXT NOT NULL,
    filename TEXT,
    depth INTEGER NOT NULL,
    size INTEGER,
    last_modified TEXT
  );
`);
const ins = db.prepare(
  `INSERT INTO objects (key, prefix, filename, depth) VALUES (?, ?, ?, ?)`,
);
ins.run("docker/registry/v2/blobs/sha256/aa/data", "docker", "data", 6);
ins.run("docker/registry/v2/repositories/foo/_manifests/tags/latest/current/link", "docker", "link", 8);
ins.run("other/file.txt", "other", "file.txt", 1);

const root = getTreeChildren(db, "");
assert(root.some((n) => n.path === "docker" && n.isFolder), "docker at root");

const underDocker = getTreeChildren(db, "docker");
assert(underDocker.length === 1, `expected 1 child, got ${underDocker.length}`);
assert(underDocker[0]!.path === "docker/registry", "registry segment");
assert(underDocker[0]!.isFolder, "registry is folder");

const underReg = getTreeChildren(db, "docker/registry");
assert(underReg[0]!.path === "docker/registry/v2", "v2 segment");

console.log("ok");

/**
 * Self-check: tri-state selection + shift range helpers.
 * Run: bun run scripts/check-selection.ts
 */
import type { TreeNode } from "../src/web/lib/api";
import {
  getCheckState,
  togglePathSelection,
  selectRange,
  hasSelectedAncestor,
  pruneRedundantPaths,
} from "../src/web/lib/selection";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function node(
  path: string,
  isFolder: boolean,
  children?: TreeNode[],
): TreeNode {
  return {
    name: path.includes("/") ? path.slice(path.lastIndexOf("/") + 1) : path,
    path,
    isFolder,
    childCount: children?.length ?? (isFolder ? 1 : 0),
    size: 0,
    lastModified: null,
  };
}

const a = node("a", true);
const a1 = node("a/1", false);
const a2 = node("a/2", false);
const a3 = node("a/3", false);
const childMap = new Map<string, TreeNode[]>([["a", [a1, a2, a3]]]);

let selected = new Set<string>();
assert(getCheckState("a", true, selected, childMap) === "unchecked", "empty");

selected = togglePathSelection(selected, "a/1", false, childMap);
assert(selected.has("a/1"), "file selected");
assert(
  getCheckState("a", true, selected, childMap) === "indeterminate",
  "folder impartial",
);

selected = togglePathSelection(selected, "a", true, childMap);
assert(getCheckState("a", true, selected, childMap) === "checked", "folder on");
assert(selected.has("a") && selected.has("a/1"), "folder + kids");

selected = togglePathSelection(selected, "a/2", false, childMap);
assert(!selected.has("a"), "ancestor exploded");
assert(selected.has("a/1") && selected.has("a/3") && !selected.has("a/2"), "omit a/2");
assert(
  getCheckState("a", true, selected, childMap) === "indeterminate",
  "partial after uncheck",
);

selected = new Set();
selected = selectRange(selected, ["a/1", "a/2", "a/3"], 0, 2);
assert(selected.size === 3, "shift range 0-2");

assert(hasSelectedAncestor("a/1/x", new Set(["a"])), "ancestor");
assert(!hasSelectedAncestor("b/1", new Set(["a"])), "no ancestor");

assert(
  pruneRedundantPaths(["a", "a/1", "a/2", "b"]).join(",") === "a,b",
  "prune covered",
);

console.log("ok");

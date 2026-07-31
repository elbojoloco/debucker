import type { TreeNode } from "./api";

export type CheckState = "checked" | "unchecked" | "indeterminate";
export type SortMode = "files" | "name" | "size" | "modified";

export const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: "files", label: "Files" },
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "modified", label: "Modified" },
];

export function sortNodes(nodes: TreeNode[], mode: SortMode): TreeNode[] {
  return [...nodes].sort((a, b) => {
    switch (mode) {
      case "files":
        if (a.isFolder !== b.isFolder) return a.isFolder ? -1 : 1;
        if (b.childCount !== a.childCount) return b.childCount - a.childCount;
        return a.name.localeCompare(b.name);
      case "name":
        return a.name.localeCompare(b.name);
      case "size":
        return (b.size ?? 0) - (a.size ?? 0) || a.name.localeCompare(b.name);
      case "modified":
        return (
          (b.lastModified ?? "").localeCompare(a.lastModified ?? "") ||
          a.name.localeCompare(b.name)
        );
    }
  });
}

/** Drop paths covered by a selected ancestor (deleting parent covers them). */
export function pruneRedundantPaths(paths: Iterable<string>): string[] {
  const sorted = [...paths].sort();
  const out: string[] = [];
  for (const p of sorted) {
    if (out.some((parent) => p === parent || p.startsWith(`${parent}/`))) {
      continue;
    }
    out.push(p);
  }
  return out;
}

/** Collect path + every loaded descendant (depth-first). */
export function collectLoadedPaths(
  path: string,
  isFolder: boolean,
  childMap: Map<string, TreeNode[]>,
): string[] {
  const out = [path];
  if (!isFolder) return out;
  const children = childMap.get(path);
  if (!children) return out;
  for (const child of children) {
    out.push(...collectLoadedPaths(child.path, child.isFolder, childMap));
  }
  return out;
}

export function hasSelectedAncestor(
  path: string,
  selected: Set<string>,
): boolean {
  const parts = path.split("/");
  for (let i = parts.length - 1; i > 0; i--) {
    if (selected.has(parts.slice(0, i).join("/"))) return true;
  }
  return false;
}

function findSelectedAncestor(
  path: string,
  selected: Set<string>,
): string | null {
  const parts = path.split("/");
  for (let i = parts.length - 1; i > 0; i--) {
    const ancestor = parts.slice(0, i).join("/");
    if (selected.has(ancestor)) return ancestor;
  }
  return null;
}

function clearPathAndDescendants(selected: Set<string>, path: string): void {
  selected.delete(path);
  const prefix = `${path}/`;
  for (const key of [...selected]) {
    if (key.startsWith(prefix)) selected.delete(key);
  }
}

export function getCheckState(
  path: string,
  isFolder: boolean,
  selected: Set<string>,
  childMap: Map<string, TreeNode[]>,
): CheckState {
  if (!isFolder) {
    return selected.has(path) || hasSelectedAncestor(path, selected)
      ? "checked"
      : "unchecked";
  }

  if (selected.has(path) || hasSelectedAncestor(path, selected)) {
    return "checked";
  }

  const children = childMap.get(path);
  if (children && children.length > 0) {
    let checked = 0;
    let partial = false;
    for (const child of children) {
      const state = getCheckState(
        child.path,
        child.isFolder,
        selected,
        childMap,
      );
      if (state === "checked") checked++;
      else if (state === "indeterminate") partial = true;
    }
    if (checked === children.length) return "checked";
    if (checked > 0 || partial) return "indeterminate";
  }

  const prefix = `${path}/`;
  for (const key of selected) {
    if (key.startsWith(prefix)) return "indeterminate";
  }
  return "unchecked";
}

export function togglePathSelection(
  selected: Set<string>,
  path: string,
  isFolder: boolean,
  childMap: Map<string, TreeNode[]>,
): Set<string> {
  const next = new Set(selected);
  const state = getCheckState(path, isFolder, selected, childMap);

  if (state === "checked") {
    const ancestor = findSelectedAncestor(path, next);
    if (ancestor) {
      // Explode selected folder into siblings, omit this path
      next.delete(ancestor);
      for (const p of collectLoadedPaths(ancestor, true, childMap)) {
        if (p === path || p.startsWith(`${path}/`)) continue;
        // skip ancestor itself — we deleted it; don't re-add
        if (p === ancestor) continue;
        next.add(p);
      }
      clearPathAndDescendants(next, path);
    } else {
      clearPathAndDescendants(next, path);
      for (const p of collectLoadedPaths(path, isFolder, childMap)) {
        next.delete(p);
      }
    }
    return next;
  }

  // unchecked or indeterminate → select this node (+ loaded descendants)
  for (const p of collectLoadedPaths(path, isFolder, childMap)) {
    next.add(p);
  }
  return next;
}

/** Shift-click range select over a flat visible path list. */
export function selectRange(
  selected: Set<string>,
  paths: string[],
  fromIndex: number,
  toIndex: number,
): Set<string> {
  const next = new Set(selected);
  const lo = Math.min(fromIndex, toIndex);
  const hi = Math.max(fromIndex, toIndex);
  for (let i = lo; i <= hi; i++) {
    const p = paths[i];
    if (p) next.add(p);
  }
  return next;
}

export function matchesFilter(node: TreeNode, query: string): boolean {
  const q = query.toLowerCase();
  return (
    node.name.toLowerCase().includes(q) || node.path.toLowerCase().includes(q)
  );
}

export function nodeOrDescendantMatches(
  node: TreeNode,
  childMap: Map<string, TreeNode[]>,
  query: string,
): boolean {
  if (matchesFilter(node, query)) return true;
  const children = childMap.get(node.path);
  if (!children) return false;
  return children.some((c) => nodeOrDescendantMatches(c, childMap, query));
}

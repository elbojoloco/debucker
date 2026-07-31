import { memo, useRef, useState, useCallback, useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, Folder, File, Loader2 } from "lucide-react";
import { api, type TreeNode } from "../lib/api";
import { buildObjectUrl } from "../lib/objectUrl";
import { ObjectActionsMenu } from "./ObjectActionsMenu";
import { TriCheckbox } from "./TriCheckbox";
import type { ActionKind } from "./ActionConfirmModal";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useBuckets } from "../hooks/useBuckets";
import { cn } from "../lib/utils";
import {
  type SortMode,
  type CheckState,
  sortNodes,
  getCheckState,
  togglePathSelection,
  selectRange,
  nodeOrDescendantMatches,
} from "../lib/selection";

interface FlatNode {
  node: TreeNode;
  depth: number;
}

function buildFlatList(
  roots: TreeNode[],
  expanded: Set<string>,
  childMap: Map<string, TreeNode[]>,
  sortMode: SortMode,
  filter: string,
): FlatNode[] {
  const out: FlatNode[] = [];
  const q = filter.trim().toLowerCase();

  function walk(nodes: TreeNode[], depth: number) {
    for (const node of sortNodes(nodes, sortMode)) {
      if (q && !nodeOrDescendantMatches(node, childMap, q)) continue;
      out.push({ node, depth });
      if (node.isFolder && expanded.has(node.path)) {
        const children = childMap.get(node.path);
        if (children) walk(children, depth + 1);
      }
    }
  }

  walk(roots, 0);
  return out;
}

/** Paths to auto-expand so filter matches deeper in loaded map become visible. */
function collectExpandForFilter(
  roots: TreeNode[],
  childMap: Map<string, TreeNode[]>,
  filter: string,
): string[] {
  const q = filter.trim().toLowerCase();
  if (!q) return [];
  const paths: string[] = [];

  function walk(nodes: TreeNode[]) {
    for (const node of nodes) {
      if (!node.isFolder) continue;
      if (nodeOrDescendantMatches(node, childMap, q)) {
        const children = childMap.get(node.path);
        if (children?.some((c) => nodeOrDescendantMatches(c, childMap, q))) {
          paths.push(node.path);
          walk(children);
        }
      }
    }
  }

  walk(roots);
  return paths;
}

const TreeRow = memo(function TreeRow({
  item,
  expanded,
  loading,
  checkState,
  onToggle,
  onSelect,
  onCheckClick,
  publicBaseUrl,
  onAction,
}: {
  item: FlatNode;
  expanded: boolean;
  loading: boolean;
  checkState: CheckState;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  onCheckClick: (path: string, shiftKey: boolean) => void;
  publicBaseUrl: string;
  onAction?: (action: ActionKind, path: string, publicUrl: string) => void;
}) {
  const { node, depth } = item;

  return (
    <div
      className={cn(
        "group flex items-center gap-0.5 rounded-md",
        checkState !== "unchecked" && "bg-accent/[0.07]",
      )}
      style={{ paddingLeft: `${depth * 14 + 4}px` }}
    >
      <TriCheckbox
        state={checkState}
        aria-label={`Select ${node.name}`}
        className="mx-0.5"
        onToggle={(shiftKey) => onCheckClick(node.path, shiftKey)}
      />
      {node.isFolder ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={expanded ? "Collapse" : "Expand"}
              className="shrink-0 rounded p-0.5 hover:bg-surface-hover"
              onClick={(e) => {
                e.stopPropagation();
                onToggle(node.path);
              }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" />
              ) : (
                <ChevronRight
                  className={cn(
                    "h-3.5 w-3.5 transition-transform duration-150",
                    expanded && "rotate-90",
                  )}
                />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {expanded ? "Collapse folder" : "Expand folder"}
          </TooltipContent>
        </Tooltip>
      ) : (
        <span className="w-5 shrink-0" />
      )}
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md py-0.5 pr-2 text-left text-sm text-text hover:bg-surface-hover"
        onClick={(e) => {
          if (e.shiftKey) {
            onCheckClick(node.path, true);
            return;
          }
          onSelect(node.path);
        }}
      >
        {node.isFolder ? (
          <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" />
        ) : (
          <File className="h-3.5 w-3.5 shrink-0 opacity-70" />
        )}
        <span className="truncate font-mono text-xs">{node.name}</span>
        {node.isFolder && node.childCount > 0 && (
          <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted">
            {node.childCount}
          </span>
        )}
      </button>
      {onAction && (
        <ObjectActionsMenu
          path={node.path}
          publicUrl={buildObjectUrl(publicBaseUrl, node.path)}
          onAction={onAction}
          folder={node.isFolder}
        />
      )}
    </div>
  );
});

export function PathTree({
  onSelectPath,
  publicBaseUrl,
  onAction,
  selected,
  onSelectedChange,
  sortMode,
  filter = "",
}: {
  onSelectPath: (path: string) => void;
  publicBaseUrl: string;
  onAction?: (action: ActionKind, path: string, publicUrl: string) => void;
  selected: Set<string>;
  onSelectedChange: (updater: (prev: Set<string>) => Set<string>) => void;
  sortMode: SortMode;
  filter?: string;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { activeId } = useBuckets();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [childMap, setChildMap] = useState<Map<string, TreeNode[]>>(new Map());
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const anchorIndexRef = useRef<number | null>(null);
  const childMapRef = useRef(childMap);
  childMapRef.current = childMap;
  const loadingRef = useRef(new Set<string>());

  const { data: roots, isLoading } = useQuery({
    queryKey: ["tree", activeId, "", "v5"],
    queryFn: () => api.tree(""),
    enabled: !!activeId,
    staleTime: 60_000,
  });

  useEffect(() => {
    for (const path of expanded) {
      if (childMapRef.current.has(path) || loadingRef.current.has(path)) continue;

      loadingRef.current.add(path);
      setLoadingPaths(new Set(loadingRef.current));

      void queryClient
        .fetchQuery({
          queryKey: ["tree", activeId, path, "v5"],
          queryFn: () => api.tree(path),
          staleTime: 120_000,
        })
        .then((children) => {
          setChildMap((prev) =>
            new Map(prev).set(path, sortNodes(children, sortMode)),
          );
        })
        .catch((err) => {
          console.error("tree load failed", path, err);
        })
        .finally(() => {
          loadingRef.current.delete(path);
          setLoadingPaths(new Set(loadingRef.current));
        });
    }
  }, [expanded, queryClient, activeId, sortMode]);

  // Auto-expand folders that contain filter matches among loaded children
  useEffect(() => {
    if (!roots || !filter.trim()) return;
    const toExpand = collectExpandForFilter(roots, childMap, filter);
    if (toExpand.length === 0) return;
    setExpanded((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const p of toExpand) {
        if (!next.has(p)) {
          next.add(p);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [roots, childMap, filter]);

  const toggle = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const flat = useMemo(
    () =>
      roots
        ? buildFlatList(roots, expanded, childMap, sortMode, filter)
        : [],
    [roots, expanded, childMap, sortMode, filter],
  );

  const flatPaths = useMemo(() => flat.map((f) => f.node.path), [flat]);
  const nodeByPath = useMemo(() => {
    const m = new Map<string, TreeNode>();
    for (const f of flat) m.set(f.node.path, f.node);
    return m;
  }, [flat]);

  const handleCheckClick = useCallback(
    (path: string, shiftKey: boolean) => {
      const index = flatPaths.indexOf(path);
      const node = nodeByPath.get(path);
      if (!node) return;

      if (shiftKey && anchorIndexRef.current != null && index >= 0) {
        onSelectedChange((prev) =>
          selectRange(prev, flatPaths, anchorIndexRef.current!, index),
        );
        return;
      }
      anchorIndexRef.current = index >= 0 ? index : null;
      onSelectedChange((prev) =>
        togglePathSelection(
          prev,
          path,
          node.isFolder,
          childMapRef.current,
        ),
      );
    },
    [flatPaths, nodeByPath, onSelectedChange],
  );

  const virtualizer = useVirtualizer({
    count: flat.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 10,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  if (flat.length === 0 && filter.trim()) {
    return (
      <p className="p-4 text-center text-xs text-muted">No folders match.</p>
    );
  }

  return (
    <div ref={parentRef} className="h-full overflow-auto p-1">
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          position: "relative",
        }}
      >
        {virtualizer.getVirtualItems().map((vItem) => {
          const item = flat[vItem.index]!;
          return (
            <div
              key={`${item.node.path}@${item.depth}`}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                height: `${vItem.size}px`,
                transform: `translateY(${vItem.start}px)`,
              }}
            >
              <TreeRow
                item={item}
                expanded={expanded.has(item.node.path)}
                loading={loadingPaths.has(item.node.path)}
                checkState={getCheckState(
                  item.node.path,
                  item.node.isFolder,
                  selected,
                  childMap,
                )}
                onToggle={toggle}
                onSelect={onSelectPath}
                onCheckClick={handleCheckClick}
                publicBaseUrl={publicBaseUrl}
                onAction={onAction}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

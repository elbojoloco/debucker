import { memo, useRef, useState, useCallback, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronRight, Folder, File, Loader2 } from "lucide-react";
import { api, type TreeNode } from "../lib/api";
import { buildObjectUrl } from "../lib/objectUrl";
import { ObjectActionsMenu } from "./ObjectActionsMenu";
import type { ActionKind } from "./ActionConfirmModal";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useBuckets } from "../hooks/useBuckets";
import { cn } from "../lib/utils";

interface FlatNode {
  node: TreeNode;
  depth: number;
}

function sortByChildCount(nodes: TreeNode[]): TreeNode[] {
  return [...nodes].sort((a, b) => {
    if (b.childCount !== a.childCount) return b.childCount - a.childCount;
    return a.name.localeCompare(b.name);
  });
}

function buildFlatList(
  roots: TreeNode[],
  expanded: Set<string>,
  childMap: Map<string, TreeNode[]>,
): FlatNode[] {
  const out: FlatNode[] = [];

  function walk(nodes: TreeNode[], depth: number) {
    for (const node of sortByChildCount(nodes)) {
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

const TreeRow = memo(function TreeRow({
  item,
  expanded,
  loading,
  onToggle,
  onSelect,
  publicBaseUrl,
  onAction,
}: {
  item: FlatNode;
  expanded: boolean;
  loading: boolean;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
  publicBaseUrl: string;
  onAction?: (action: ActionKind, path: string, publicUrl: string) => void;
}) {
  const { node, depth } = item;

  return (
    <div
      className="flex items-center gap-0.5"
      style={{ paddingLeft: `${depth * 14 + 4}px` }}
    >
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
        onClick={() => onSelect(node.path)}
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
}: {
  onSelectPath: (path: string) => void;
  publicBaseUrl: string;
  onAction?: (action: ActionKind, path: string, publicUrl: string) => void;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { activeId } = useBuckets();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [childMap, setChildMap] = useState<Map<string, TreeNode[]>>(new Map());
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());

  const { data: roots, isLoading } = useQuery({
    queryKey: ["tree", activeId, "", "v4"],
    queryFn: () => api.tree(""),
    enabled: !!activeId,
    staleTime: 60_000,
  });

  useEffect(() => {
    for (const path of expanded) {
      if (childMap.has(path) || loadingPaths.has(path)) continue;

      setLoadingPaths((prev) => new Set(prev).add(path));
      void queryClient
        .fetchQuery({
          queryKey: ["tree", activeId, path, "v4"],
          queryFn: () => api.tree(path),
          staleTime: 120_000,
        })
        .then((children) => {
          setChildMap((prev) =>
            new Map(prev).set(path, sortByChildCount(children)),
          );
        })
        .finally(() => {
          setLoadingPaths((prev) => {
            const next = new Set(prev);
            next.delete(path);
            return next;
          });
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, queryClient]);

  const toggle = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const flat = roots ? buildFlatList(roots, expanded, childMap) : [];

  const virtualizer = useVirtualizer({
    count: flat.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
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
          const item = flat[vItem.index];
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
                onToggle={toggle}
                onSelect={onSelectPath}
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

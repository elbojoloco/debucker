import { useState, useRef, useMemo, useCallback, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Search, FolderOpen, Folder, File, ExternalLink, Trash2 } from "lucide-react";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { api } from "../lib/api";
import { buildObjectUrl } from "../lib/objectUrl";
import {
  type SortMode,
  type CheckState,
  SORT_OPTIONS,
  sortNodes,
  selectRange,
  hasSelectedAncestor,
} from "../lib/selection";
import { PathTree } from "../components/PathTree";
import { ResizableSplit } from "../components/ResizableSplit";
import { EmptyState } from "../components/EmptyState";
import { CopyButton } from "../components/CopyButton";
import { IconButton } from "../components/IconButton";
import { TriCheckbox } from "../components/TriCheckbox";
import { ObjectActionsMenu } from "../components/ObjectActionsMenu";
import { ActionConfirmModal } from "../components/ActionConfirmModal";
import { ActionProgressModal } from "../components/ActionProgressModal";
import { useObjectActions } from "../hooks/useObjectActions";
import { useBuckets } from "../hooks/useBuckets";
import { cn } from "../lib/utils";

const PAGE_SIZE = 200;

type ListRow = {
  key: string;
  name: string;
  isFolder: boolean;
  childCount: number;
  size: number;
  lastModified: string | null;
};

function listCheckState(row: ListRow, selected: Set<string>): CheckState {
  if (!row.isFolder) {
    return selected.has(row.key) || hasSelectedAncestor(row.key, selected)
      ? "checked"
      : "unchecked";
  }
  if (selected.has(row.key) || hasSelectedAncestor(row.key, selected)) {
    return "checked";
  }
  const prefix = `${row.key}/`;
  for (const k of selected) {
    if (k.startsWith(prefix)) return "indeterminate";
  }
  return "unchecked";
}

export function Explorer({
  onOpenSettings,
  onGoDashboard,
}: {
  onOpenSettings?: () => void;
  onGoDashboard?: () => void;
}) {
  const [selectedPath, setSelectedPath] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sortMode, setSortMode] = useState<SortMode>("files");
  const debouncedSearch = useDebouncedValue(search, 350);
  const listRef = useRef<HTMLDivElement>(null);
  const listAnchorRef = useRef<number | null>(null);
  const actions = useObjectActions();
  const { activeId } = useBuckets();

  useEffect(() => {
    setSelected(new Set());
    listAnchorRef.current = null;
  }, [activeId]);

  const { data: stats } = useQuery({
    queryKey: ["stats", activeId],
    queryFn: api.stats,
    enabled: !!activeId,
    staleTime: 60_000,
  });

  const publicBaseUrl =
    stats?.publicBaseUrl ?? "https://static.woovin.com";

  const listMode = useMemo(() => {
    if (debouncedSearch.length >= 2) return "search" as const;
    if (selectedPath) return "browse" as const;
    return "idle" as const;
  }, [debouncedSearch, selectedPath]);

  const treeFilter = search.trim();

  const {
    data: searchObjects,
    isLoading: searchLoading,
    isFetching: searchFetching,
  } = useQuery({
    queryKey: ["objects", activeId, "search", debouncedSearch, offset],
    queryFn: () =>
      api.objects({
        q: debouncedSearch,
        limit: PAGE_SIZE,
        offset,
        skipCount: true,
      }),
    enabled: !!activeId && !!stats?.synced && listMode === "search",
    staleTime: 0,
  });

  const {
    data: browseChildren,
    isLoading: browseLoading,
    isFetching: browseFetching,
  } = useQuery({
    queryKey: ["tree", activeId, selectedPath, "v5"],
    queryFn: () => api.tree(selectedPath),
    enabled: !!activeId && !!stats?.synced && listMode === "browse",
    staleTime: 0,
  });

  const handleSelectPath = useCallback((path: string) => {
    setSelectedPath(path);
    setOffset(0);
    setSearch("");
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setOffset(0);
    if (value.length >= 2) setSelectedPath("");
  }, []);

  const rows: ListRow[] = useMemo(() => {
    let list: ListRow[] = [];
    if (listMode === "browse") {
      list = (browseChildren ?? []).map((n) => ({
        key: n.path,
        name: n.name,
        isFolder: n.isFolder,
        childCount: n.childCount,
        size: n.size ?? 0,
        lastModified: n.lastModified ?? null,
      }));
    } else if (listMode === "search") {
      list = (searchObjects?.rows ?? []).map((r) => {
        const key = String(r.key);
        return {
          key,
          name: key.includes("/") ? key.slice(key.lastIndexOf("/") + 1) : key,
          isFolder: false,
          childCount: 0,
          size: Number(r.size ?? 0),
          lastModified: r.last_modified != null ? String(r.last_modified) : null,
        };
      });
    }
    return sortNodes(
      list.map((r) => ({
        name: r.name,
        path: r.key,
        isFolder: r.isFolder,
        childCount: r.childCount,
        size: r.size,
        lastModified: r.lastModified,
      })),
      sortMode,
    ).map((n) => ({
      key: n.path,
      name: n.name,
      isFolder: n.isFolder,
      childCount: n.childCount,
      size: n.size,
      lastModified: n.lastModified,
    }));
  }, [listMode, browseChildren, searchObjects, sortMode]);

  const rowKeys = useMemo(() => rows.map((r) => r.key), [rows]);

  const handleListCheck = useCallback(
    (key: string, shiftKey: boolean) => {
      const index = rowKeys.indexOf(key);
      if (shiftKey && listAnchorRef.current != null && index >= 0) {
        setSelected((prev) =>
          selectRange(prev, rowKeys, listAnchorRef.current!, index),
        );
        return;
      }
      listAnchorRef.current = index >= 0 ? index : null;
      setSelected((prev) => {
        const next = new Set(prev);
        const row = rows.find((r) => r.key === key);
        if (!row) return prev;
        const state = listCheckState(row, prev);
        if (state === "checked") {
          next.delete(key);
          if (row.isFolder) {
            const prefix = `${key}/`;
            for (const k of [...next]) {
              if (k.startsWith(prefix)) next.delete(k);
            }
          }
        } else {
          next.add(key);
        }
        return next;
      });
    },
    [rowKeys, rows],
  );

  const selectAllVisible = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const k of rowKeys) next.add(k);
      return next;
    });
  }, [rowKeys]);

  const deselectAll = useCallback(() => {
    setSelected(new Set());
    listAnchorRef.current = null;
  }, []);

  const hasMore =
    listMode === "search" ? (searchObjects?.hasMore ?? false) : false;
  const isLoading =
    listMode === "search"
      ? searchLoading || searchFetching
      : browseLoading || browseFetching;

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 36,
    overscan: 8,
  });

  const breadcrumbs = useMemo(() => {
    if (!selectedPath) return [];
    return selectedPath.split("/");
  }, [selectedPath]);

  if (!stats?.configured) {
    return (
      <EmptyState
        title="Connect your bucket"
        description="Configure S3 credentials in Settings before using the explorer."
        actionLabel="Open Settings"
        onAction={onOpenSettings}
      />
    );
  }

  if (!stats?.synced) {
    return (
      <EmptyState
        title="No bucket data yet"
        description="Run a sync from the Dashboard to index object keys locally."
        actionLabel="Go to Dashboard"
        onAction={onGoDashboard}
      />
    );
  }

  return (
    <div className="relative flex h-full flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Explorer</h1>
        <p className="mt-1 text-sm text-muted">
          Expand folders in the tree, or search paths (min 2 chars). Lists direct children only — fast.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] max-w-lg flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder="Search paths… e.g. shipments/ or 12345/"
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-accent"
          />
        </div>

        <label className="flex items-center gap-1.5 text-xs text-muted">
          <span className="sr-only">Sort</span>
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            className="rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-text outline-none focus:border-accent"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                Sort: {o.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={selectAllVisible}
            disabled={rowKeys.length === 0}
            className="rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-text hover:bg-surface-hover disabled:opacity-40"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={deselectAll}
            disabled={selected.size === 0}
            className="rounded-lg border border-border bg-surface px-2.5 py-2 text-xs text-text hover:bg-surface-hover disabled:opacity-40"
          >
            Deselect all
          </button>
        </div>
      </div>

      {breadcrumbs.length > 0 && listMode === "browse" && (
        <div className="flex flex-wrap items-center gap-1 font-mono text-xs">
          <button
            type="button"
            onClick={() => {
              setSelectedPath("");
              setOffset(0);
            }}
            className="text-accent hover:underline"
          >
            root
          </button>
          {breadcrumbs.map((part, i) => {
            const path = breadcrumbs.slice(0, i + 1).join("/");
            return (
              <span key={path} className="flex items-center gap-1">
                <span className="text-muted">/</span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPath(path);
                    setOffset(0);
                  }}
                  className="text-accent hover:underline"
                >
                  {part}
                </button>
              </span>
            );
          })}
        </div>
      )}

      <ResizableSplit
        storageKey="debucker-explorer-folder-width"
        defaultWidth={260}
        minWidth={160}
        maxWidth={560}
        className="min-h-0 flex-1 rounded-xl border border-border bg-surface"
        left={
          <>
            <div className="shrink-0 border-b border-border px-3 py-2 text-xs font-medium uppercase tracking-wider text-muted">
              Folders
              {treeFilter ? (
                <span className="ml-1.5 font-normal normal-case tracking-normal">
                  · filtered
                </span>
              ) : null}
            </div>
            <div className="min-h-0 flex-1">
              <PathTree
                onSelectPath={handleSelectPath}
                publicBaseUrl={publicBaseUrl}
                onAction={actions.handleAction}
                selected={selected}
                onSelectedChange={(updater) => setSelected(updater)}
                sortMode={sortMode}
                filter={treeFilter}
              />
            </div>
          </>
        }
        right={
          <>
            <div className="shrink-0 border-b border-border px-3 py-2 text-xs text-muted">
              {listMode === "idle" && (
                <span className="flex items-center gap-1.5">
                  <FolderOpen className="h-3.5 w-3.5" />
                  Select a folder or search to list paths
                </span>
              )}
              {listMode !== "idle" &&
                (isLoading
                  ? "Loading…"
                  : `${rows.length} item(s)${hasMore ? "+" : ""}${
                      listMode === "browse" ? ` in ${selectedPath}/` : ""
                    }`)}
            </div>

            <div ref={listRef} className="min-h-0 flex-1 overflow-auto">
              {listMode === "idle" ? (
                <div className="flex flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted">
                  <FolderOpen className="h-8 w-8 opacity-40" />
                  <p>
                    Use the tree for top-level folders like{" "}
                    <code className="text-accent">shipments</code>.
                  </p>
                  <p>
                    Or search a prefix, e.g.{" "}
                    <code className="text-accent">images/</code>
                  </p>
                </div>
              ) : rows.length === 0 ? (
                <p className="p-4 text-center text-sm text-muted">No paths found.</p>
              ) : (
                <div
                  style={{
                    height: `${virtualizer.getTotalSize()}px`,
                    position: "relative",
                  }}
                >
                  {virtualizer.getVirtualItems().map((item) => {
                    const row = rows[item.index]!;
                    const url = buildObjectUrl(publicBaseUrl, row.key);
                    const check = listCheckState(row, selected);
                    return (
                      <div
                        key={item.key}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          height: `${item.size}px`,
                          transform: `translateY(${item.start}px)`,
                        }}
                        className={cn(
                          "group flex items-center gap-2 border-b border-border/30 px-3 font-mono text-xs hover:bg-surface-hover",
                          check !== "unchecked" && "bg-accent/[0.07]",
                        )}
                      >
                        <TriCheckbox
                          state={check}
                          aria-label={`Select ${row.key}`}
                          onToggle={(shiftKey) =>
                            handleListCheck(row.key, shiftKey)
                          }
                        />
                        {row.isFolder ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              if (e.shiftKey) {
                                handleListCheck(row.key, true);
                                return;
                              }
                              handleSelectPath(row.key);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left text-accent hover:underline"
                          >
                            <Folder className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{row.key}</span>
                            {row.childCount > 0 && (
                              <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted">
                                {row.childCount}
                              </span>
                            )}
                          </button>
                        ) : (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={url}
                            onClick={(e) => {
                              if (e.shiftKey) {
                                e.preventDefault();
                                handleListCheck(row.key, true);
                              }
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-accent hover:underline"
                          >
                            <File className="h-3.5 w-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{row.key}</span>
                          </a>
                        )}
                        <span className="flex shrink-0 items-center gap-0.5">
                          {!row.isFolder && (
                            <>
                              <IconButton
                                tooltip="Open in new tab"
                                onClick={() =>
                                  window.open(
                                    url,
                                    "_blank",
                                    "noopener,noreferrer",
                                  )
                                }
                              >
                                <ExternalLink className="h-3 w-3" />
                              </IconButton>
                              <CopyButton
                                text={url}
                                label="Copy URL"
                                iconClassName="h-3 w-3"
                              />
                            </>
                          )}
                          <ObjectActionsMenu
                            path={row.key}
                            publicUrl={url}
                            onAction={actions.handleAction}
                            folder={row.isFolder}
                          />
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {listMode === "search" && (offset > 0 || hasMore) && (
              <div className="flex shrink-0 gap-2 border-t border-border p-2">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                  className="rounded-lg bg-bg px-3 py-1.5 text-xs disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!hasMore}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                  className="rounded-lg bg-bg px-3 py-1.5 text-xs disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </>
        }
      />

      {selected.size > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-border bg-surface/95 px-4 py-2.5 shadow-lg backdrop-blur-sm">
            <span className="text-sm tabular-nums text-text">
              <strong>{selected.size}</strong>
              <span className="text-muted"> selected</span>
            </span>
            <button
              type="button"
              onClick={deselectAll}
              className="rounded-lg px-2.5 py-1.5 text-xs text-muted hover:bg-surface-hover hover:text-text"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() =>
                void actions.handleBulkDelete(selected, deselectAll)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-xs font-medium text-white hover:bg-danger/90"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          </div>
        </div>
      )}

      <ActionConfirmModal
        open={actions.confirmOpen}
        action={actions.confirmAction}
        scope={actions.scope}
        bulkPaths={actions.confirmPaths}
        scopeError={actions.scopeError}
        loading={actions.scopeLoading}
        newPath={actions.newPath}
        onNewPathChange={actions.setNewPath}
        onConfirm={() => void actions.runConfirmed()}
        onCancel={actions.cancelConfirm}
      />

      <ActionProgressModal
        open={actions.progressOpen}
        actionLabel={actions.progressLabel}
        event={actions.progressEvent}
        error={actions.progressError}
        onClose={actions.closeProgress}
      />
    </div>
  );
}

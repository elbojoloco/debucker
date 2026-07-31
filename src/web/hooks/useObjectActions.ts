import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ActionKind } from "../components/ActionConfirmModal";
import {
  fetchScope,
  runActionStream,
  type PathScope,
  type ProgressEvent,
} from "../lib/actions";
import { pruneRedundantPaths } from "../lib/selection";

export function useObjectActions() {
  const queryClient = useQueryClient();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ActionKind>("delete");
  const [confirmPath, setConfirmPath] = useState("");
  const [confirmPaths, setConfirmPaths] = useState<string[]>([]);
  const [scope, setScope] = useState<PathScope | null>(null);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [scopeLoading, setScopeLoading] = useState(false);
  const [newPath, setNewPath] = useState("");
  const [onSuccess, setOnSuccess] = useState<(() => void) | null>(null);

  const [progressOpen, setProgressOpen] = useState(false);
  const [progressEvent, setProgressEvent] = useState<ProgressEvent | null>(null);
  const [progressError, setProgressError] = useState<string | null>(null);
  const [progressLabel, setProgressLabel] = useState("");

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries();
  }, [queryClient]);

  const openFileView = useCallback((url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  const openFileDownload = useCallback((url: string, path: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = path.split("/").pop() || "download";
    a.rel = "noopener";
    a.click();
  }, []);

  const handleAction = useCallback(
    async (action: ActionKind, path: string, publicUrl: string) => {
      if (action === "view") {
        const s = await fetchScope(path);
        if (s.isFolder) {
          window.alert("View in browser is only available for a single file.");
          return;
        }
        openFileView(publicUrl);
        return;
      }

      if (action === "download") {
        const s = await fetchScope(path);
        if (s.isFolder) {
          window.alert("Download is only available for a single file.");
          return;
        }
        openFileDownload(publicUrl, path);
        return;
      }

      setConfirmAction(action);
      setConfirmPath(path);
      setConfirmPaths([path]);
      setNewPath(path);
      setOnSuccess(null);
      setConfirmOpen(true);
      setScopeLoading(true);
      setScope(null);
      setScopeError(null);

      try {
        const s = await fetchScope(path);
        setScope(s);
      } catch (err) {
        setScopeError(
          err instanceof Error ? err.message : "Failed to load scope",
        );
      } finally {
        setScopeLoading(false);
      }
    },
    [openFileView, openFileDownload],
  );

  const handleBulkDelete = useCallback(
    async (paths: Iterable<string>, afterSuccess?: () => void) => {
      const pruned = pruneRedundantPaths(paths);
      if (pruned.length === 0) return;

      setConfirmAction("delete");
      setConfirmPath(pruned[0]!);
      setConfirmPaths(pruned);
      setNewPath("");
      // ponytail: wrap so React doesn't treat the fn as a state updater
      setOnSuccess(() => afterSuccess ?? null);
      setConfirmOpen(true);
      setScopeLoading(true);
      setScope(null);
      setScopeError(null);

      try {
        const scopes = await Promise.all(pruned.map((p) => fetchScope(p)));
        const objectCount = scopes.reduce((n, s) => n + s.objectCount, 0);
        if (objectCount === 0) {
          setScopeError("No objects found for the selection");
          return;
        }
        setScope({
          path:
            pruned.length === 1
              ? pruned[0]!
              : `${pruned.length} selected paths`,
          isFolder: pruned.length > 1 || scopes.some((s) => s.isFolder),
          objectCount,
          sampleKeys: pruned.slice(0, 12),
        });
      } catch (err) {
        setScopeError(
          err instanceof Error ? err.message : "Failed to load scope",
        );
      } finally {
        setScopeLoading(false);
      }
    },
    [],
  );

  const runConfirmed = useCallback(async () => {
    if (!scope) return;

    setConfirmOpen(false);
    setProgressOpen(true);
    setProgressEvent(null);
    setProgressError(null);
    setProgressLabel(confirmAction === "delete" ? "Deleting" : "Renaming");

    const onEvent = (e: ProgressEvent) => {
      setProgressEvent(e);
      if (e.type === "error") setProgressError(e.message);
    };

    try {
      if (confirmAction === "delete") {
        const paths =
          confirmPaths.length > 0 ? confirmPaths : [confirmPath];
        const total = scope.objectCount;
        let base = 0;
        let failed = 0;

        onEvent({
          type: "start",
          total,
          path: paths[0]!,
          action: "delete",
        });

        for (const path of paths) {
          await runActionStream(
            "/api/actions/delete",
            { path },
            (e) => {
              if (e.type === "progress") {
                onEvent({
                  type: "progress",
                  current: base + e.current,
                  total,
                  key: e.key,
                });
              } else if (e.type === "done") {
                base += e.current;
                failed += e.failed;
              } else if (e.type === "error") {
                onEvent(e);
              }
              // ignore per-path start
            },
          );
        }

        onEvent({ type: "done", current: base, total, failed });
        onSuccess?.();
      } else if (confirmAction === "rename") {
        const target = newPath.trim();
        if (!target) throw new Error("New path is required");
        await runActionStream(
          "/api/actions/rename",
          { path: confirmPath, newPath: target },
          onEvent,
        );
      }
      invalidate();
    } catch (err) {
      setProgressError(err instanceof Error ? err.message : "Action failed");
    }
  }, [
    confirmAction,
    confirmPath,
    confirmPaths,
    newPath,
    scope,
    onSuccess,
    invalidate,
  ]);

  const closeProgress = useCallback(() => {
    setProgressOpen(false);
    setProgressEvent(null);
    setProgressError(null);
  }, []);

  const cancelConfirm = useCallback(() => {
    setConfirmOpen(false);
    setScope(null);
    setScopeError(null);
    setConfirmPaths([]);
    setOnSuccess(null);
  }, []);

  return {
    handleAction,
    handleBulkDelete,
    confirmOpen,
    confirmAction,
    confirmPaths,
    scope,
    scopeError,
    scopeLoading,
    newPath,
    setNewPath,
    runConfirmed,
    cancelConfirm,
    progressOpen,
    progressEvent,
    progressError,
    progressLabel,
    closeProgress,
  };
}

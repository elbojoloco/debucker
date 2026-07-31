import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ActionKind } from "../components/ActionConfirmModal";
import {
  fetchScope,
  runActionStream,
  type PathScope,
  type ProgressEvent,
} from "../lib/actions";

export function useObjectActions() {
  const queryClient = useQueryClient();

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ActionKind>("delete");
  const [confirmPath, setConfirmPath] = useState("");
  const [scope, setScope] = useState<PathScope | null>(null);
  const [scopeError, setScopeError] = useState<string | null>(null);
  const [scopeLoading, setScopeLoading] = useState(false);
  const [newPath, setNewPath] = useState("");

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
      setNewPath(path);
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
        await runActionStream(
          "/api/actions/delete",
          { path: confirmPath },
          onEvent,
        );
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
  }, [confirmAction, confirmPath, newPath, scope, invalidate]);

  const closeProgress = useCallback(() => {
    setProgressOpen(false);
    setProgressEvent(null);
    setProgressError(null);
  }, []);

  const cancelConfirm = useCallback(() => {
    setConfirmOpen(false);
    setScope(null);
    setScopeError(null);
  }, []);

  return {
    handleAction,
    confirmOpen,
    confirmAction,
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

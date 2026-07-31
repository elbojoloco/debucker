import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, Folder, File } from "lucide-react";
import type { PathScope } from "../lib/actions";
import { cn } from "../lib/utils";

export type ActionKind = "delete" | "rename" | "view" | "download";

const LABELS: Record<ActionKind, string> = {
  delete: "Delete",
  rename: "Rename",
  view: "View in browser",
  download: "Download",
};

interface ActionConfirmModalProps {
  open: boolean;
  action: ActionKind;
  scope: PathScope | null;
  /** When deleting multiple selection roots, list them instead of one path. */
  bulkPaths?: string[];
  scopeError?: string | null;
  loading?: boolean;
  newPath: string;
  onNewPathChange: (v: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ActionConfirmModal({
  open,
  action,
  scope,
  bulkPaths,
  scopeError,
  loading,
  newPath,
  onNewPathChange,
  onConfirm,
  onCancel,
}: ActionConfirmModalProps) {
  const isDestructive = action === "delete";
  const count = scope?.objectCount ?? 0;
  const isBulk = (bulkPaths?.length ?? 0) > 1;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={onCancel}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            transition={{ type: "spring", duration: 0.3 }}
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "rounded-full p-2",
                  isDestructive ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent",
                )}
              >
                {isDestructive ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : scope?.isFolder ? (
                  <Folder className="h-5 w-5" />
                ) : (
                  <File className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold">{LABELS[action]}</h2>
                {loading ? (
                  <p className="mt-1 text-sm text-muted">Loading scope…</p>
                ) : scopeError ? (
                  <p className="mt-2 text-sm text-danger">{scopeError}</p>
                ) : scope ? (
                  <>
                    <p className="mt-2 text-sm text-muted">
                      {action === "delete" && (
                        <>
                          Permanently delete{" "}
                          <strong className="text-text">
                            {count.toLocaleString()} object
                            {count !== 1 ? "s" : ""}
                          </strong>
                          {isBulk
                            ? ` across ${bulkPaths!.length} paths`
                            : scope.isFolder
                              ? " under folder"
                              : ""}
                          :
                        </>
                      )}
                      {action === "rename" && (
                        <>
                          Rename{" "}
                          <strong className="text-text">
                            {count.toLocaleString()} object
                            {count !== 1 ? "s" : ""}
                          </strong>
                          {scope.isFolder ? " in folder" : ""}:
                        </>
                      )}
                      {(action === "view" || action === "download") && (
                        <>Open this file in your browser:</>
                      )}
                    </p>
                    {isBulk ? (
                      <ul className="mt-2 max-h-32 overflow-auto rounded-lg bg-bg px-3 py-2 text-xs text-accent">
                        {bulkPaths!.map((p) => (
                          <li key={p} className="truncate font-mono">
                            {p}
                          </li>
                        ))}
                        {count > 0 && (
                          <li className="mt-1 text-muted">
                            {count.toLocaleString()} object
                            {count !== 1 ? "s" : ""} total
                          </li>
                        )}
                      </ul>
                    ) : (
                      <>
                        <p className="mt-2 truncate rounded-lg bg-bg px-3 py-2 font-mono text-xs text-accent">
                          {scope.path}
                        </p>
                        {scope.isFolder &&
                          action !== "view" &&
                          action !== "download" && (
                            <ul className="mt-2 max-h-24 overflow-auto text-xs text-muted">
                              {scope.sampleKeys.map((k) => (
                                <li key={k} className="truncate font-mono">
                                  {k}
                                </li>
                              ))}
                              {count > scope.sampleKeys.length && (
                                <li>
                                  …and {count - scope.sampleKeys.length} more
                                </li>
                              )}
                            </ul>
                          )}
                      </>
                    )}
                    {action === "rename" && (
                      <div className="mt-4">
                        <label className="text-xs font-medium text-muted">
                          New path
                        </label>
                        <input
                          type="text"
                          value={newPath}
                          onChange={(e) => onNewPathChange(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-sm outline-none focus:border-accent"
                          placeholder="new/prefix/path"
                        />
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="rounded-lg px-4 py-2 text-sm text-muted hover:bg-surface-hover hover:text-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  loading ||
                  !!scopeError ||
                  !scope ||
                  (action === "rename" && !newPath.trim())
                }
                onClick={onConfirm}
                className={cn(
                  "rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-40",
                  isDestructive ? "bg-danger hover:bg-danger/90" : "bg-accent hover:bg-accent-dim",
                )}
              >
                {LABELS[action]}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

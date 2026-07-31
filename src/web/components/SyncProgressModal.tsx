import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Loader2, CheckCircle2, AlertTriangle, X } from "lucide-react";
import type { SyncEvent } from "../lib/api";
import { formatNumber } from "../lib/utils";
import { cn } from "../lib/utils";

interface SyncProgressModalProps {
  open: boolean;
  syncing: boolean;
  event: SyncEvent | null;
  error: string | null;
  onClose: () => void;
}

export function SyncProgressModal({
  open,
  syncing,
  event,
  error,
  onClose,
}: SyncProgressModalProps) {
  // Keep last listed across phase events (fts) so the count doesn't drop to 0
  const listed =
    event?.type === "progress" || event?.type === "done" ? event.listed : null;
  const [retainedListed, setRetainedListed] = useState(0);
  useEffect(() => {
    if (listed != null) setRetainedListed(listed);
    if (!open) setRetainedListed(0);
  }, [listed, open]);
  const displayListed = listed ?? retainedListed;

  const phase =
    event?.type === "phase"
      ? event.phase
      : event?.type === "done"
        ? "done"
        : "listing";
  const failed = !!error || event?.type === "error";
  const finished = !syncing;
  const success =
    finished && !failed && (event?.type === "done" || displayListed > 0);

  const label = syncing
    ? phase === "fts"
      ? "Building search index…"
      : "Listing objects…"
    : failed
      ? "Sync failed"
      : success
        ? "Sync complete"
        : "Sync finished";

  useEffect(() => {
    if (!open || syncing || failed || event?.type !== "done") return;
    const t = window.setTimeout(onClose, 1800);
    return () => window.clearTimeout(t);
  }, [open, syncing, failed, event?.type, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={finished ? onClose : undefined}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div
                className={cn(
                  "rounded-full p-2",
                  failed
                    ? "bg-danger/15 text-danger"
                    : success
                      ? "bg-success/15 text-success"
                      : "bg-accent/15 text-accent",
                )}
              >
                {syncing ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : failed ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <CheckCircle2 className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold">Bucket sync</h2>
                <p className="mt-1 text-sm text-muted">{label}</p>
                {displayListed > 0 && (
                  <p className="mt-2 font-mono text-sm tabular-nums text-text">
                    {formatNumber(displayListed)} objects listed
                  </p>
                )}
                {error && (
                  <p className="mt-2 text-sm text-danger">{error}</p>
                )}
              </div>
              {finished && (
                <button
                  type="button"
                  aria-label="Close"
                  onClick={onClose}
                  className="rounded p-1 text-muted hover:bg-surface-hover hover:text-text"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {finished && (
              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-dim"
                >
                  Close
                </button>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

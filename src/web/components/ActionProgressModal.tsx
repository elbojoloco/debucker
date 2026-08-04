import { motion, AnimatePresence } from "framer-motion";
import { Loader2, CheckCircle2, XCircle } from "lucide-react";
import type { ProgressEvent } from "../lib/actions";
import { cn } from "../lib/utils";

interface ActionProgressModalProps {
  open: boolean;
  actionLabel: string;
  event: ProgressEvent | null;
  error: string | null;
  onClose: () => void;
}

export function ActionProgressModal({
  open,
  actionLabel,
  event,
  error,
  onClose,
}: ActionProgressModalProps) {
  const total = event?.type === "start" ? event.total : event?.type === "progress" ? event.total : event?.type === "done" ? event.total : 0;
  const current =
    event?.type === "progress"
      ? event.current
      : event?.type === "done"
        ? event.current
        : 0;
  const pct = total > 0 ? Math.round((current / total) * 100) : 0;
  const done = event?.type === "done";
  const failed = event?.type === "done" ? event.failed : 0;
  const running = open && !done && !error;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4"
        >
          <motion.div
            initial={{ scale: 0.95, y: 8 }}
            animate={{ scale: 1, y: 0 }}
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl"
          >
            <div className="flex items-center gap-3">
              {error ? (
                <XCircle className="h-8 w-8 text-danger" />
              ) : done ? (
                <CheckCircle2
                  className={cn(
                    "h-8 w-8",
                    failed > 0 ? "text-warning" : "text-success",
                  )}
                />
              ) : (
                <Loader2 className="h-8 w-8 animate-spin text-accent" />
              )}
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">
                  {error
                    ? "Action failed"
                    : done
                      ? failed > 0
                        ? "Completed with errors"
                        : "Completed"
                      : `${actionLabel}…`}
                </h2>
                {error && (
                  <p className="mt-1 text-sm text-danger">{error}</p>
                )}
                {event?.type === "start" && (
                  <p className="mt-1 text-sm text-muted">
                    {event.total.toLocaleString()} objects
                  </p>
                )}
              </div>
            </div>

            {!error && (
              <div className="mt-4">
                <div className="h-2 overflow-hidden rounded-full bg-bg">
                  <motion.div
                    className="h-full rounded-full bg-accent"
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.15 }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-xs text-muted">
                  <span>
                    {current.toLocaleString()} / {total.toLocaleString()}
                  </span>
                  <span>{pct}%</span>
                </div>
                {event?.type === "progress" && (
                  <p className="mt-2 truncate font-mono text-[10px] text-muted">
                    {event.key}
                  </p>
                )}
                {event?.type === "aborting-uploads" && (
                  <p className="mt-2 font-mono text-[10px] text-muted">
                    Aborting incomplete uploads: {event.current}/{event.total}
                  </p>
                )}
                {done && failed > 0 && (
                  <p className="mt-2 text-xs text-warning">
                    {failed} object(s) failed — run sync to refresh index.
                  </p>
                )}
              </div>
            )}

            {(done || error) && (
              <button
                type="button"
                onClick={onClose}
                className="mt-6 w-full rounded-lg bg-accent py-2 text-sm font-medium text-white hover:bg-accent-dim"
              >
                Close
              </button>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

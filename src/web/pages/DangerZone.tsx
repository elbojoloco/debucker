import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { runActionStream, type ProgressEvent } from "../lib/actions";
import { ActionProgressModal } from "../components/ActionProgressModal";
import { EmptyState } from "../components/EmptyState";
import { useBuckets } from "../hooks/useBuckets";
import { cn } from "../lib/utils";

export function DangerZone({
  onOpenSettings,
}: {
  onOpenSettings?: () => void;
}) {
  const { activeId } = useBuckets();
  const queryClient = useQueryClient();
  const [confirm, setConfirm] = useState("");
  const [progressOpen, setProgressOpen] = useState(false);
  const [progressEvent, setProgressEvent] = useState<ProgressEvent | null>(
    null,
  );
  const [progressError, setProgressError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const { data: stats } = useQuery({
    queryKey: ["stats", activeId],
    queryFn: api.stats,
    enabled: !!activeId,
  });

  const bucketName = stats?.bucket ?? "";
  const incompleteUploads = stats?.incompleteUploadCount ?? 0;
  const matched = !!bucketName && confirm.trim() === bucketName;

  if (!stats?.configured) {
    return (
      <EmptyState
        title="Connect your bucket"
        description="Configure credentials in Settings before using danger-zone actions."
        actionLabel="Open Settings"
        onAction={onOpenSettings}
      />
    );
  }

  const runEmpty = async () => {
    if (!matched || running) return;
    setRunning(true);
    setProgressOpen(true);
    setProgressEvent(null);
    setProgressError(null);

    try {
      await runActionStream(
        "/api/actions/empty-bucket",
        { confirmBucket: confirm.trim() },
        (e) => {
          setProgressEvent(e);
          if (e.type === "error") setProgressError(e.message);
        },
      );
      setConfirm("");
      await queryClient.invalidateQueries();
    } catch (err) {
      setProgressError(err instanceof Error ? err.message : "Empty failed");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Danger zone</h1>
        <p className="mt-1 text-sm text-muted">
          Irreversible actions against{" "}
          <code className="text-accent">{bucketName || "—"}</code>.
        </p>
      </div>

      <section className="rounded-xl border border-danger/40 bg-danger/5 p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-danger/15 p-2 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-danger">Empty bucket</h2>
            <p className="mt-1 text-sm text-muted">
              Permanently delete every object in this bucket, then clear the
              local index. This cannot be undone.
            </p>

            {incompleteUploads > 0 && (
              <p className="mt-2 text-sm text-warning">
                {incompleteUploads} incomplete multipart upload
                {incompleteUploads === 1 ? "" : "s"} will also be aborted.
                These don&apos;t show up as objects but count toward your
                provider&apos;s storage. Prefer aborting them one at a time?
                Use the Uploads page instead.
              </p>
            )}

            <label className="mt-4 block text-xs font-medium text-muted">
              Type <span className="font-mono text-text">{bucketName}</span> to
              confirm
              <input
                type="text"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={bucketName}
                className="mt-1.5 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-sm text-text outline-none focus:border-danger"
              />
            </label>

            <button
              type="button"
              disabled={!matched || running}
              onClick={() => void runEmpty()}
              className={cn(
                "mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-white",
                "bg-danger hover:bg-danger/90 disabled:opacity-40",
              )}
            >
              <Trash2 className="h-4 w-4" />
              {running ? "Emptying…" : "Empty bucket"}
            </button>
          </div>
        </div>
      </section>

      <ActionProgressModal
        open={progressOpen}
        actionLabel="Emptying bucket"
        event={progressEvent}
        error={progressError}
        onClose={() => {
          setProgressOpen(false);
          setProgressEvent(null);
          setProgressError(null);
        }}
      />
    </div>
  );
}

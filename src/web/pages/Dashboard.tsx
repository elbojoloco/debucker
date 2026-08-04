import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { api } from "../lib/api";
import { StatCard } from "../components/StatCard";
import { EmptyState } from "../components/EmptyState";
import { SyncProgressModal } from "../components/SyncProgressModal";
import { useSync } from "../hooks/useSync";
import { useBuckets } from "../hooks/useBuckets";
import { formatNumber } from "../lib/utils";
import { cn } from "../lib/utils";

interface DashboardProps {
  onNavigate: (page: string) => void;
}

export function Dashboard({ onNavigate }: DashboardProps) {
  const [showSyncModal, setShowSyncModal] = useState(false);
  const sync = useSync();
  const { activeId } = useBuckets();

  const { data: stats, isLoading } = useQuery({
    queryKey: ["stats", activeId],
    queryFn: api.stats,
    enabled: !!activeId,
    refetchInterval: sync.syncing ? 2000 : false,
  });

  const { data: patterns } = useQuery({
    queryKey: ["patterns", activeId],
    queryFn: api.patterns,
    enabled: !!activeId && !!stats?.synced,
  });

  const handleSync = async () => {
    setShowSyncModal(true);
    await sync.startSync();
  };

  if (isLoading) {
    return (
      <div className="grid animate-pulse gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-surface" />
        ))}
      </div>
    );
  }

  if (!stats?.configured) {
    return (
      <EmptyState
        title="Connect your bucket"
        description="Add S3-compatible credentials in Settings, then sync object keys from your bucket."
        actionLabel="Open Settings"
        onAction={() => onNavigate("settings")}
      />
    );
  }

  if (!stats.synced) {
    return (
      <>
        <EmptyState
          title="No bucket data yet"
          description="Sync lists all object keys from your bucket into a local SQLite index. Nothing is downloaded."
          actionLabel={sync.syncing ? "Syncing…" : "Sync bucket"}
          onAction={() => void handleSync()}
          secondaryActionLabel="Settings"
          onSecondaryAction={() => onNavigate("settings")}
        />
        <SyncProgressModal
          open={showSyncModal}
          syncing={sync.syncing}
          event={sync.event}
          error={sync.error}
          onClose={() => setShowSyncModal(false)}
        />
      </>
    );
  }

  const depthPatterns = patterns?.filter((p) => p.category === "depth") ?? [];
  const extPatterns = patterns?.filter((p) => p.category === "extension") ?? [];
  const chartTotal = Math.max(stats.objectCount, 1);

  return (
    <>
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
            <p className="mt-1 text-sm text-muted">
              {stats.bucket && (
                <span className="font-mono">{stats.bucket}</span>
              )}
              {stats.lastSyncAt && (
                <span>
                  {" "}
                  · Last sync {new Date(stats.lastSyncAt).toLocaleString()}
                </span>
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={sync.syncing}
              className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-4 w-4", sync.syncing && "animate-spin")}
              />
              {sync.syncing ? "Syncing…" : "Sync bucket"}
            </button>
          </div>
        </div>

        {!!stats.incompleteUploadCount && (
          <button
            type="button"
            onClick={() => onNavigate("uploads")}
            className="flex w-full items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-left hover:bg-warning/15"
          >
            <AlertTriangle className="h-5 w-5 shrink-0 text-warning" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="font-medium text-warning">
                {stats.incompleteUploadCount} incomplete multipart upload
                {stats.incompleteUploadCount === 1 ? "" : "s"}
              </span>
              <span className="text-muted">
                {" "}
                sitting in this bucket — invisible to object listing, still
                billed by your provider. Go to Uploads to manage them.
              </span>
            </span>
          </button>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard label="Total objects" value={stats.objectCount} />
          <StatCard label="Top-level prefixes" value={stats.uniquePrefixes} />
          <StatCard label="Endpoint" value={stats.endpoint ?? "—"} />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface p-5">
            <h2 className="mb-4 text-sm font-medium uppercase tracking-wider text-muted">
              Path depth distribution
            </h2>
            <div className="space-y-2">
              {depthPatterns.slice(0, 10).map((p) => (
                <div key={p.label} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 font-mono text-xs">
                    {p.label}
                  </span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-bg">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${(p.count / chartTotal) * 100}%` }}
                    />
                  </div>
                  <span className="w-16 text-right text-xs tabular-nums text-muted">
                    {formatNumber(p.count)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface p-5">
            <h2 className="mb-4 text-sm font-medium uppercase tracking-wider text-muted">
              Top file extensions
            </h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {extPatterns.map((p) => (
                <div
                  key={p.label}
                  className="flex justify-between rounded-lg bg-bg px-3 py-2 font-mono text-sm"
                >
                  <span>{p.label}</span>
                  <span className="text-muted">{formatNumber(p.count)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <SyncProgressModal
        open={showSyncModal}
        syncing={sync.syncing}
        event={sync.event}
        error={sync.error}
        onClose={() => setShowSyncModal(false)}
      />
    </>
  );
}

import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Save,
  Plug,
  Cloud,
  RefreshCw,
  Plus,
  Trash2,
} from "lucide-react";
import { api, type Settings as SettingsData } from "../lib/api";
import { SyncProgressModal } from "../components/SyncProgressModal";
import { useSync } from "../hooks/useSync";
import { useBuckets } from "../hooks/useBuckets";
import { cn } from "../lib/utils";

type FormState = SettingsData & { label: string };

export function Settings() {
  const queryClient = useQueryClient();
  const sync = useSync();
  const buckets = useBuckets();
  const [showSyncModal, setShowSyncModal] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message?: string;
    error?: string;
  } | null>(null);

  // Default selection to active bucket once list loads.
  useEffect(() => {
    if (!selectedId && buckets.activeId) {
      setSelectedId(buckets.activeId);
    }
  }, [buckets.activeId, selectedId]);

  const { data, isLoading } = useQuery({
    queryKey: ["settings", selectedId],
    queryFn: () =>
      selectedId === buckets.activeId
        ? api.settings()
        : api.bucketSettings(selectedId!),
    enabled: !!selectedId,
  });

  useEffect(() => {
    if (data) {
      setForm({
        ...data,
        label: data.label ?? "",
      });
      setTestResult(null);
    }
  }, [data]);

  const selectBucket = (id: string) => {
    if (id === selectedId) return;
    setForm(null);
    setSelectedId(id);
    if (id !== buckets.activeId) {
      buckets.activate.mutate(id);
    }
  };

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!selectedId || !form) throw new Error("Nothing to save");
      const body = {
        label: form.label,
        accessKeyId: form.accessKeyId,
        secretAccessKey: form.secretAccessKey,
        endpoint: form.endpoint,
        bucket: form.bucket,
        publicBaseUrl: form.publicBaseUrl,
        region: form.region,
      };
      if (selectedId === buckets.activeId) {
        return api.saveSettings(body);
      }
      return api.updateBucket(selectedId, body);
    },
    onSuccess: (saved) => {
      setForm({
        ...saved,
        label: saved.label ?? form?.label ?? "",
      });
      setTestResult(null);
      void queryClient.invalidateQueries();
    },
  });

  const testMutation = useMutation({
    mutationFn: () =>
      api.testSettings({
        accessKeyId: form?.accessKeyId,
        secretAccessKey: form?.secretAccessKey,
        endpoint: form?.endpoint,
        bucket: form?.bucket,
        region: form?.region,
      }),
    onSuccess: setTestResult,
    onError: (err) =>
      setTestResult({
        ok: false,
        error: err instanceof Error ? err.message : "Test failed",
      }),
  });

  if (buckets.isError) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
          Could not load buckets. Restart the API (`bun run dev`) if you just
          migrated data, then refresh.
        </p>
        <p className="text-xs text-muted">
          {buckets.error instanceof Error
            ? buckets.error.message
            : "Unknown error"}
        </p>
      </div>
    );
  }

  if (buckets.isLoading || isLoading || !form || !selectedId) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-48 rounded-lg bg-surface" />
        <div className="h-64 rounded-xl bg-surface" />
      </div>
    );
  }

  const field = (
    label: string,
    key: keyof FormState,
    opts?: { secret?: boolean; placeholder?: string; mono?: boolean },
  ) => (
    <div>
      <label className="text-xs font-medium text-muted">{label}</label>
      <input
        type={opts?.secret ? "password" : "text"}
        value={String(form[key] ?? "")}
        placeholder={opts?.placeholder}
        onChange={(e) =>
          setForm((f) => (f ? { ...f, [key]: e.target.value } : f))
        }
        className={cn(
          "mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm outline-none focus:border-accent",
          opts?.mono && "font-mono",
        )}
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted">
          Credentials and indexes live per bucket under{" "}
          <code className="rounded bg-bg px-1 font-mono text-xs">
            data/buckets/
          </code>
        </p>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-medium text-accent">Buckets</div>
          <button
            type="button"
            disabled={buckets.create.isPending}
            onClick={() => {
              buckets.create.mutate(undefined, {
                onSuccess: (created) => {
                  setForm(null);
                  setSelectedId(created.id);
                },
              });
            }}
            className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs hover:bg-surface-hover disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add bucket
          </button>
        </div>
        <ul className="space-y-1">
          {(buckets.data ?? []).map((b) => (
            <li key={b.id}>
              <button
                type="button"
                onClick={() => selectBucket(b.id)}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  selectedId === b.id
                    ? "bg-accent/20 text-accent"
                    : "text-muted hover:bg-surface-hover hover:text-text",
                )}
              >
                <span className="truncate">
                  {b.label || b.bucket || b.id}
                  {b.active ? (
                    <span className="ml-2 text-[10px] uppercase tracking-wide opacity-70">
                      active
                    </span>
                  ) : null}
                </span>
                <span className="ml-2 shrink-0 font-mono text-xs opacity-60">
                  {b.bucket || "—"}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {(buckets.data?.length ?? 0) > 1 && (
          <button
            type="button"
            disabled={buckets.remove.isPending}
            onClick={() => {
              if (
                !confirm(
                  "Delete this bucket connection and its local index? This cannot be undone.",
                )
              ) {
                return;
              }
              const deleting = selectedId;
              buckets.remove.mutate(deleting, {
                onSuccess: (res) => setSelectedId(res.activeId),
              });
            }}
            className="flex items-center gap-1.5 text-xs text-danger hover:underline disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete selected bucket
          </button>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center gap-2 text-sm font-medium text-accent">
          <Cloud className="h-4 w-4" />
          Bucket connection
        </div>

        {field("Label", "label", { placeholder: "Friendly name" })}
        {field("Access key ID", "accessKeyId", { mono: true })}
        {field("Secret access key", "secretAccessKey", {
          secret: true,
          placeholder: form.hasSecret ? "Leave blank to keep current" : "",
        })}
        {field("Endpoint URL", "endpoint", {
          mono: true,
          placeholder: "https://account-id.r2.cloudflarestorage.com",
        })}
        {field("Region (optional)", "region", {
          mono: true,
          placeholder: "auto for R2 — Hetzner: fsn1 / nbg1 / hel1",
        })}
        {field("Bucket name", "bucket", { mono: true })}
        {field("Public base URL (optional)", "publicBaseUrl", {
          mono: true,
          placeholder: "https://cdn.example.com — used for View/Download links",
        })}

        {testResult && (
          <p
            className={cn(
              "rounded-lg px-3 py-2 text-sm",
              testResult.ok
                ? "bg-success/10 text-success"
                : "bg-danger/10 text-danger",
            )}
          >
            {testResult.ok
              ? testResult.message
              : (testResult.error ?? "Connection failed")}
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            disabled={testMutation.isPending}
            onClick={() => testMutation.mutate()}
            className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface-hover disabled:opacity-50"
          >
            <Plug className="h-4 w-4" />
            {testMutation.isPending ? "Testing…" : "Test connection"}
          </button>
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={() => saveMutation.mutate()}
            className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? "Saving…" : "Save settings"}
          </button>
          {form.configured && selectedId === buckets.activeId && (
            <button
              type="button"
              disabled={sync.syncing}
              onClick={() => {
                setShowSyncModal(true);
                void sync.startSync();
              }}
              className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface-hover disabled:opacity-50"
            >
              <RefreshCw
                className={cn("h-4 w-4", sync.syncing && "animate-spin")}
              />
              {sync.syncing ? "Syncing…" : "Sync bucket"}
            </button>
          )}
        </div>
      </div>

      <SyncProgressModal
        open={showSyncModal}
        syncing={sync.syncing}
        event={sync.event}
        error={sync.error}
        onClose={() => setShowSyncModal(false)}
      />
    </div>
  );
}

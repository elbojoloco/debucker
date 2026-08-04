import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import {
  api,
  uploadFile,
  uploadFileMultipart,
  type IncompleteUpload,
  type MultipartUploadHandle,
} from "../lib/api";
import { fetchScope } from "../lib/actions";
import { EmptyState } from "../components/EmptyState";
import { TriCheckbox } from "../components/TriCheckbox";
import { useBuckets } from "../hooks/useBuckets";
import { cn, formatBytes } from "../lib/utils";

function UploadRow({
  upload,
  selected,
  onToggle,
  onAbort,
  aborting,
}: {
  upload: IncompleteUpload;
  selected: boolean;
  onToggle: () => void;
  onAbort: () => void;
  aborting: boolean;
}) {
  return (
    <tr className="group border-b border-border last:border-0 hover:bg-surface-hover">
      <td className="w-8 px-3 py-2.5">
        <TriCheckbox
          state={selected ? "checked" : "unchecked"}
          onToggle={onToggle}
          aria-label={`Select ${upload.key}`}
        />
      </td>
      <td className="min-w-0 px-3 py-2.5">
        <span className="block truncate font-mono text-sm" title={upload.key}>
          {upload.key}
        </span>
      </td>
      <td className="px-3 py-2.5 text-xs text-muted">
        {upload.initiated
          ? new Date(upload.initiated).toLocaleString()
          : "—"}
      </td>
      <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted">
        {upload.parts >= 0 ? upload.parts : "—"}
      </td>
      <td className="px-3 py-2.5 text-right text-xs tabular-nums text-muted">
        {upload.bytesUploaded >= 0 ? formatBytes(upload.bytesUploaded) : "—"}
      </td>
      <td className="px-3 py-2.5 text-right">
        <button
          type="button"
          disabled={aborting}
          onClick={onAbort}
          className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-danger opacity-0 hover:bg-danger/10 group-hover:opacity-100 disabled:opacity-50"
        >
          {aborting ? "Aborting…" : "Abort"}
        </button>
      </td>
    </tr>
  );
}

function AbortConfirm({
  keys,
  onConfirm,
  onCancel,
  busy,
}: {
  keys: string[];
  onConfirm: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div className="rounded-full bg-danger/15 p-2 text-danger">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">Abort upload{keys.length !== 1 ? "s" : ""}</h2>
            <p className="mt-2 text-sm text-muted">
              Discards the parts already uploaded for{" "}
              <strong className="text-text">
                {keys.length} upload{keys.length !== 1 ? "s" : ""}
              </strong>
              . The client will need to start the upload over.
            </p>
            <ul className="mt-2 max-h-32 overflow-auto rounded-lg bg-bg px-3 py-2 text-xs text-accent">
              {keys.map((k) => (
                <li key={k} className="truncate font-mono">
                  {k}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg px-4 py-2 text-sm text-muted hover:bg-surface-hover hover:text-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="rounded-lg bg-danger px-4 py-2 text-sm font-medium text-white hover:bg-danger/90 disabled:opacity-50"
          >
            {busy ? "Aborting…" : "Abort"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Matches the server's MAX_SINGLE_PUT_BYTES (src/server/uploads.ts) — below this,
// one PUT is simpler; at or above it, chunked multipart avoids buffering the
// whole file in server memory and lets a failed chunk retry on its own.
const MULTIPART_THRESHOLD = 32 * 1024 * 1024;

function UploadPanel({ bucket }: { bucket: string }) {
  const queryClient = useQueryClient();
  const [path, setPath] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [collision, setCollision] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const collisionCheck = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finalKey = useMemo(() => {
    const trimmedPath = path.trim().replace(/^\/+/, "");
    if (!file) return trimmedPath;
    if (!trimmedPath) return file.name;
    return trimmedPath.endsWith("/") ? trimmedPath + file.name : trimmedPath;
  }, [path, file]);

  const checkCollision = useCallback((key: string) => {
    if (collisionCheck.current) clearTimeout(collisionCheck.current);
    if (!key) {
      setCollision(null);
      return;
    }
    collisionCheck.current = setTimeout(() => {
      fetchScope(key)
        .then((scope) => setCollision(scope.objectCount))
        .catch(() => setCollision(null));
    }, 300);
  }, []);

  const onPick = (f: File | null) => {
    setFile(f);
    setResult(null);
    setError(null);
    if (f) checkCollision(path.trim() ? finalKeyFor(path, f) : f.name);
  };

  function finalKeyFor(p: string, f: File): string {
    const trimmed = p.trim().replace(/^\/+/, "");
    if (!trimmed) return f.name;
    return trimmed.endsWith("/") ? trimmed + f.name : trimmed;
  }

  const onPathChange = (v: string) => {
    setPath(v);
    setResult(null);
    if (file) checkCollision(finalKeyFor(v, file));
  };

  const canUpload = !!file && !!finalKey.trim() && !finalKey.includes("..");
  const handleRef = useRef<MultipartUploadHandle | null>(null);

  const handleUpload = async () => {
    if (!file || !canUpload) return;
    setProgress(0);
    setError(null);
    setResult(null);
    try {
      let res: { key: string };
      if (file.size >= MULTIPART_THRESHOLD) {
        const handle = uploadFileMultipart(finalKey, file, setProgress);
        handleRef.current = handle;
        res = await handle.promise;
      } else {
        res = await uploadFile(finalKey, file, setProgress);
      }
      setResult({ key: res.key });
      setFile(null);
      setPath("");
      setCollision(null);
      if (inputRef.current) inputRef.current.value = "";
      await queryClient.invalidateQueries();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed";
      if (message !== "cancelled") setError(message);
    } finally {
      setProgress(null);
      handleRef.current = null;
    }
  };

  const handleCancel = () => {
    handleRef.current?.cancel();
  };

  return (
    <div className="rounded-xl border border-border bg-surface p-5">
      <h2 className="text-sm font-medium uppercase tracking-wider text-muted">
        Upload a file
      </h2>
      <p className="mt-1 text-xs text-muted">
        Uploads to <span className="font-mono text-text">{bucket}</span>. Files under{" "}
        {formatBytes(MULTIPART_THRESHOLD)} go in one request; larger files are split into{" "}
        {formatBytes(16 * 1024 * 1024)} chunks and uploaded as a multipart upload, so a
        stalled transfer shows up on this same page instead of vanishing.
      </p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onPick(f);
        }}
        onClick={() => inputRef.current?.click()}
        className={cn(
          "mt-4 flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors",
          dragOver ? "border-accent bg-accent/5" : "border-border hover:border-accent/50",
        )}
      >
        <UploadCloud className="h-8 w-8 text-muted" />
        {file ? (
          <p className="text-sm">
            <span className="font-medium">{file.name}</span>{" "}
            <span className="text-muted">({formatBytes(file.size)})</span>
          </p>
        ) : (
          <p className="text-sm text-muted">
            Drag a file here, or click to choose one
          </p>
        )}
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        />
      </div>

      <label className="mt-4 block text-xs font-medium text-muted">
        Destination key
        <input
          type="text"
          value={path}
          onChange={(e) => onPathChange(e.target.value)}
          placeholder="folder/subfolder/ (blank = bucket root)"
          autoComplete="off"
          spellCheck={false}
          className="mt-1.5 w-full rounded-lg border border-border bg-bg px-3 py-2 font-mono text-sm outline-none focus:border-accent"
        />
      </label>

      {file && (
        <p className="mt-2 truncate rounded-lg bg-bg px-3 py-2 font-mono text-xs text-accent" title={finalKey}>
          → {finalKey}
        </p>
      )}

      {collision !== null && collision > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          An object already exists at this key — uploading will overwrite it.
        </p>
      )}

      {progress !== null && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-bg">
            <div
              className="h-full rounded-full bg-accent transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between">
            <p className="text-xs text-muted">{progress}%</p>
            {handleRef.current && (
              <button
                type="button"
                onClick={handleCancel}
                className="text-xs text-danger hover:underline"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {result && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-success">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Uploaded to {result.key}
        </p>
      )}

      {error && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-danger">
          <X className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={!canUpload || progress !== null}
        onClick={() => void handleUpload()}
        className="mt-4 flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-dim disabled:opacity-40"
      >
        {progress !== null ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <UploadCloud className="h-4 w-4" />
        )}
        {progress !== null ? "Uploading…" : "Upload"}
      </button>
    </div>
  );
}

export function Uploads() {
  const { activeId, active } = useBuckets();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<IncompleteUpload[] | null>(null);
  const [aborting, setAborting] = useState<Set<string>>(new Set());
  const [abortError, setAbortError] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["uploads", activeId],
    queryFn: api.uploads,
    enabled: !!activeId,
  });

  const uploads = data?.uploads ?? [];
  const uploadKey = (u: IncompleteUpload) => `${u.key}::${u.uploadId}`;

  const toggle = (u: IncompleteUpload) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const k = uploadKey(u);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) =>
      prev.size === uploads.length ? new Set() : new Set(uploads.map(uploadKey)),
    );
  };

  const runAbort = async (targets: IncompleteUpload[]) => {
    setAbortError(null);
    setAborting(new Set(targets.map(uploadKey)));
    try {
      const res = await api.abortUploads(
        targets.map((u) => ({ key: u.key, uploadId: u.uploadId })),
      );
      if (res.failed.length > 0) {
        setAbortError(
          `${res.failed.length} upload(s) failed to abort: ${res.failed
            .map((f) => f.key)
            .join(", ")}`,
        );
      }
      setSelected((prev) => {
        const next = new Set(prev);
        for (const t of targets) next.delete(uploadKey(t));
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["uploads", activeId] });
      await queryClient.invalidateQueries({ queryKey: ["stats", activeId] });
    } catch (err) {
      setAbortError(err instanceof Error ? err.message : "Abort failed");
    } finally {
      setAborting(new Set());
      setConfirming(null);
    }
  };

  if (!activeId) return null;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Uploads</h1>
        <p className="mt-1 text-sm text-muted">
          Incomplete multipart uploads sitting in{" "}
          <span className="font-mono text-text">{active?.bucket ?? "—"}</span> — invisible
          to the object explorer, still billed by your provider until aborted.
        </p>
      </div>

      <div className="rounded-xl border border-border bg-surface">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-3">
            <TriCheckbox
              state={
                uploads.length === 0
                  ? "unchecked"
                  : selected.size === uploads.length
                    ? "checked"
                    : selected.size === 0
                      ? "unchecked"
                      : "indeterminate"
              }
              onToggle={toggleAll}
              aria-label="Select all"
            />
            <h2 className="text-sm font-medium uppercase tracking-wider text-muted">
              Incomplete uploads {uploads.length > 0 && `(${uploads.length})`}
            </h2>
          </div>
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() =>
                setConfirming(uploads.filter((u) => selected.has(uploadKey(u))))
              }
              className="flex items-center gap-1.5 rounded-lg bg-danger/10 px-3 py-1.5 text-xs font-medium text-danger hover:bg-danger/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Abort {selected.size} selected
            </button>
          )}
        </div>

        {abortError && (
          <p className="border-b border-border px-4 py-2 text-xs text-danger">
            {abortError}
          </p>
        )}

        {isLoading ? (
          <div className="p-8 text-center text-sm text-muted">Loading…</div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-danger">
            {error instanceof Error ? error.message : "Failed to load uploads"}
          </div>
        ) : uploads.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No incomplete uploads"
              description="Every multipart upload in this bucket has either finished or been aborted."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wider text-muted">
                  <th className="w-8 px-3 py-2"></th>
                  <th className="px-3 py-2">Key</th>
                  <th className="px-3 py-2">Started</th>
                  <th className="px-3 py-2 text-right">Parts</th>
                  <th className="px-3 py-2 text-right">Uploaded</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {uploads.map((u) => (
                  <UploadRow
                    key={uploadKey(u)}
                    upload={u}
                    selected={selected.has(uploadKey(u))}
                    onToggle={() => toggle(u)}
                    onAbort={() => setConfirming([u])}
                    aborting={aborting.has(uploadKey(u))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <UploadPanel bucket={active?.bucket ?? "—"} />

      {confirming && (
        <AbortConfirm
          keys={confirming.map((u) => u.key)}
          busy={aborting.size > 0}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void runAbort(confirming)}
        />
      )}
    </div>
  );
}

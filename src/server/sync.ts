import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { getDb, setMeta } from "../db/client";
import { getConfig, requireConfig } from "../db/config";
import { runBucketSync, type SyncProgressEvent } from "../sync/bucket-sync";

export const syncApp = new Hono();

let syncRunning = false;

export function isSyncRunning(): boolean {
  return syncRunning;
}

function persistProgress(e: SyncProgressEvent): void {
  if (e.type === "progress") {
    setMeta("sync_listed", String(e.listed));
  } else if (e.type === "phase") {
    setMeta("sync_phase", e.phase);
  } else if (e.type === "done") {
    setMeta("sync_status", "done");
    setMeta("sync_listed", String(e.listed));
    setMeta("sync_phase", "done");
  } else if (e.type === "error") {
    setMeta("sync_status", "error");
    setMeta("sync_error", e.message);
  } else if (e.type === "start") {
    setMeta("sync_status", "running");
    setMeta("sync_listed", "0");
    setMeta("sync_phase", "listing");
    setMeta("sync_error", "");
    setMeta("sync_started_at", new Date().toISOString());
  }
}

syncApp.get("/api/sync/status", (c) => {
  const db = getDb();
  const meta = (key: string) => {
    const row = db
      .prepare("SELECT value FROM sync_meta WHERE key = ?")
      .get(key) as { value: string } | null;
    return row?.value ?? null;
  };

  return c.json({
    running: syncRunning,
    status: meta("sync_status") ?? "idle",
    listed: meta("sync_listed") ? parseInt(meta("sync_listed")!, 10) : 0,
    phase: meta("sync_phase"),
    error: meta("sync_error"),
    startedAt: meta("sync_started_at"),
    configured: !!getConfig(db),
  });
});

syncApp.post("/api/sync", async (c) => {
  if (syncRunning) {
    return c.json({ error: "Sync already in progress" }, 409);
  }

  let config;
  try {
    config = requireConfig();
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : "Not configured" },
      400,
    );
  }

  return streamSSE(c, async (stream) => {
    syncRunning = true;
    const db = getDb();

    const emit = (e: SyncProgressEvent) => {
      persistProgress(e);
      stream.writeSSE({
        event: e.type,
        data: JSON.stringify(e),
      });
    };

    try {
      await runBucketSync(db, config, emit);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sync failed";
      emit({ type: "error", message });
    } finally {
      syncRunning = false;
    }
  });
});

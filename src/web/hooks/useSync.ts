import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { runSyncStream, type SyncEvent } from "../lib/api";

export function useSync() {
  const queryClient = useQueryClient();
  const [syncing, setSyncing] = useState(false);
  const [event, setEvent] = useState<SyncEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const startSync = useCallback(async () => {
    setSyncing(true);
    setEvent(null);
    setError(null);

    let lastListed = 0;
    let sawDone = false;
    let sawError = false;

    try {
      await runSyncStream((e) => {
        setEvent(e);
        if (e.type === "progress") lastListed = e.listed;
        if (e.type === "done") {
          sawDone = true;
          lastListed = e.listed;
        }
        if (e.type === "error") {
          sawError = true;
          setError(e.message);
        }
      });

      if (!sawError && !sawDone) {
        setEvent({ type: "done", listed: lastListed });
      }

      await queryClient.invalidateQueries();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }, [queryClient]);

  return { syncing, event, error, startSync };
}

import { useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  FolderTree,
  Settings as SettingsIcon,
  RefreshCw,
  Skull,
  UploadCloud,
} from "lucide-react";
import { Dashboard } from "./pages/Dashboard";
import { Explorer } from "./pages/Explorer";
import { Settings } from "./pages/Settings";
import { DangerZone } from "./pages/DangerZone";
import { Uploads } from "./pages/Uploads";
import { ThemeToggle } from "./components/ThemeToggle";
import { useTheme } from "./hooks/useTheme";
import { useBuckets } from "./hooks/useBuckets";
import { cn } from "./lib/utils";

type Page = "dashboard" | "explorer" | "uploads" | "settings" | "danger";

const NAV: { id: Page; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "explorer", label: "Explorer", icon: FolderTree },
  { id: "uploads", label: "Uploads", icon: UploadCloud },
  { id: "settings", label: "Settings", icon: SettingsIcon },
  { id: "danger", label: "Danger zone", icon: Skull },
];

export default function App() {
  const [page, setPage] = useState<Page>("dashboard");
  const queryClient = useQueryClient();
  const { preference, set: setTheme } = useTheme();
  const isFetching = useIsFetching();
  const buckets = useBuckets();

  const handleRefresh = async () => {
    await queryClient.refetchQueries({ type: "active" });
  };

  const displayLabel =
    buckets.active?.label ||
    buckets.active?.bucket ||
    (buckets.isLoading ? "…" : "No bucket");

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col border-r border-border bg-surface">
        <div className="border-b border-border px-4 py-5">
          <h1 className="text-lg font-bold tracking-tight text-accent">
            debucker
          </h1>
          <p className="text-xs text-muted">S3 bucket inspector</p>
          <label className="mt-3 block">
            <span className="sr-only">Active bucket</span>
            <select
              value={buckets.activeId ?? ""}
              disabled={!buckets.data?.length || buckets.activate.isPending}
              onChange={(e) => {
                const id = e.target.value;
                if (id && id !== buckets.activeId) {
                  buckets.activate.mutate(id);
                }
              }}
              className="mt-1 w-full truncate rounded-lg border border-border bg-bg px-2 py-1.5 text-xs text-text outline-none focus:border-accent disabled:opacity-50"
              title={displayLabel}
            >
              {(buckets.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label || b.bucket || b.id}
                </option>
              ))}
            </select>
          </label>
        </div>
        <nav className="flex flex-1 flex-col gap-1 p-3">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPage(id)}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors",
                page === id
                  ? "bg-accent/20 text-accent"
                  : "text-muted hover:bg-surface-hover hover:text-text",
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </nav>
        <div className="space-y-2 border-t border-border p-3">
          <ThemeToggle preference={preference} onChange={setTheme} />
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isFetching > 0}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-bg px-3 py-2 text-xs text-muted hover:text-text disabled:opacity-50"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isFetching > 0 && "animate-spin")}
            />
            {isFetching > 0 ? "Refreshing…" : "Refresh data"}
          </button>
        </div>
      </aside>

      <main className="min-h-0 flex-1 overflow-auto p-6">
        {page === "dashboard" && (
          <Dashboard
            key={buckets.activeId ?? "none"}
            onNavigate={(p) => setPage(p as Page)}
          />
        )}
        {page === "explorer" && (
          <Explorer
            key={buckets.activeId ?? "none"}
            onOpenSettings={() => setPage("settings")}
            onGoDashboard={() => setPage("dashboard")}
          />
        )}
        {page === "uploads" && <Uploads key={buckets.activeId ?? "none"} />}
        {page === "settings" && <Settings />}
        {page === "danger" && (
          <DangerZone
            key={buckets.activeId ?? "none"}
            onOpenSettings={() => setPage("settings")}
          />
        )}
      </main>
    </div>
  );
}

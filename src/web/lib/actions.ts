const API_BASE = "";

export interface PathScope {
  path: string;
  isFolder: boolean;
  objectCount: number;
  sampleKeys: string[];
}

export type ProgressEvent =
  | { type: "start"; total: number; path: string; action: string }
  | { type: "progress"; current: number; total: number; key: string }
  | { type: "aborting-uploads"; current: number; total: number }
  | { type: "done"; current: number; total: number; failed: number }
  | { type: "error"; message: string };

export async function fetchScope(path: string): Promise<PathScope> {
  const res = await fetch(
    `${API_BASE}/api/scope?path=${encodeURIComponent(path)}`,
  );
  if (!res.ok) throw new Error(`Failed to load scope (${res.status})`);
  return res.json() as Promise<PathScope>;
}

export async function runActionStream(
  endpoint:
    | "/api/actions/delete"
    | "/api/actions/rename"
    | "/api/actions/empty-bucket",
  body: Record<string, string>,
  onEvent: (event: ProgressEvent) => void,
): Promise<void> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Action failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const parse = (flush = false) => {
    const parts = buffer.split("\n\n");
    buffer = flush ? "" : (parts.pop() ?? "");
    for (const part of parts) {
      const dataLine = part.split("\n").find((l) => l.startsWith("data:"));
      if (!dataLine) continue;
      const json = dataLine.slice(5).trim();
      if (!json) continue;
      try {
        onEvent(JSON.parse(json) as ProgressEvent);
      } catch {
        /* skip malformed chunk */
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    parse();
  }

  buffer += decoder.decode();
  parse(true);
}

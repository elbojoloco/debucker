export interface ParsedKey {
  key: string;
  prefix: string;
  filename: string | null;
  depth: number;
}

export function parseKey(key: string): ParsedKey {
  const depth = key.includes("/") ? key.split("/").length : 1;
  const slashIdx = key.indexOf("/");

  if (slashIdx === -1) {
    return {
      key,
      prefix: key,
      filename: null,
      depth: 1,
    };
  }

  const prefix = key.slice(0, slashIdx);
  const filename = key.slice(slashIdx + 1) || null;

  return { key, prefix, filename, depth };
}

export function getExtension(filename: string | null): string {
  if (!filename) return "(none)";
  const dot = filename.lastIndexOf(".");
  if (dot === -1) return "(no ext)";
  return filename.slice(dot + 1).toLowerCase() || "(no ext)";
}

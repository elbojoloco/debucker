/** Build public CDN URL for an object key, e.g. https://static.woovin.com/12345/photo.jpg */
export function buildObjectUrl(baseUrl: string, key: string): string {
  const base = baseUrl.replace(/\/$/, "");
  const path = key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${base}/${path}`;
}

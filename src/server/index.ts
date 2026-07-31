import { join } from "path";
import { serveStatic } from "hono/bun";
import { app } from "./api";

const PROJECT_ROOT = join(import.meta.dir, "../..");
const DIST_WEB = join(PROJECT_ROOT, "dist/web");

const serveDist = serveStatic({ root: DIST_WEB });
const serveSpa = serveStatic({ root: DIST_WEB, path: "index.html" });

/** Serve built UI; never intercept /api routes (fixes 404 on /api/config etc.). */
app.use("*", async (c, next) => {
  if (c.req.path.startsWith("/api/")) {
    return next();
  }
  const res = await serveDist(c, next);
  if (res && res.status !== 404) return res;
  return next();
});

app.get("*", async (c, next) => {
  if (c.req.path.startsWith("/api/")) {
    return next();
  }
  return serveSpa(c, next);
});

const port = 3847;
console.log(`debucker API + UI → http://127.0.0.1:${port}`);
console.log(`(Run 'bun run build:web' first if UI is missing)`);

Bun.serve({
  hostname: "127.0.0.1",
  port,
  fetch: app.fetch,
});

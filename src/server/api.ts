import { Hono } from "hono";
import { cors } from "hono/cors";
import { actionsApp } from "./actions";
import { bucketsApp } from "./buckets";
import { settingsApp } from "./settings";
import { syncApp } from "./sync";
import { uploadsApp } from "./uploads";
import { getConfigPublic } from "../db/config";
import { getDb } from "../db/client";
import { getObjects, getPatterns, getStats, getTreeChildren } from "../db/queries";

const corsMiddleware = cors({
  origin: [
    "http://127.0.0.1:3847",
    "http://localhost:3847",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
  ],
});

export const app = new Hono();

app.use("/api/*", corsMiddleware);

app.route("/", actionsApp);
app.route("/", bucketsApp);
app.route("/", settingsApp);
app.route("/", syncApp);
app.route("/", uploadsApp);

app.get("/api/config", (c) => {
  const cfg = getConfigPublic(getDb());
  return c.json({
    publicBaseUrl: cfg.publicBaseUrl,
    configured: cfg.configured,
  });
});

app.get("/api/stats", (c) => {
  const stats = getStats(getDb());
  return c.json({
    ...stats,
    synced: stats.objectCount > 0,
  });
});

app.get("/api/patterns", (c) => {
  return c.json(getPatterns(getDb()));
});

app.get("/api/objects", (c) => {
  const limit = Math.min(parseInt(c.req.query("limit") ?? "100", 10), 500);
  const offset = parseInt(c.req.query("offset") ?? "0", 10);
  const prefix = c.req.query("prefix");
  const q = c.req.query("q");
  const direct = c.req.query("direct") === "1";
  const skipCount = c.req.query("skipCount") === "1" || !!q;

  return c.json(
    getObjects(getDb(), { prefix, q, limit, offset, direct, skipCount }),
  );
});

app.get("/api/tree", (c) => {
  const path = c.req.query("path") ?? "";
  return c.json(getTreeChildren(getDb(), path));
});

if (import.meta.main) {
  const port = 3847;
  console.log(`debucker API → http://127.0.0.1:${port}`);
  Bun.serve({
    hostname: "127.0.0.1",
    port,
    fetch: app.fetch,
  });
}

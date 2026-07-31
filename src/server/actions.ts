import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { getDb } from "../db/client";
import { getPathScope } from "../db/queries";
import { deletePath, renamePath, type ProgressEvent } from "../r2/actions";

export const actionsApp = new Hono();

actionsApp.get("/api/scope", (c) => {
  const path = c.req.query("path")?.trim();
  if (!path) return c.json({ error: "path is required" }, 400);
  return c.json(getPathScope(getDb(), path));
});

function streamAction(
  c: Parameters<typeof streamSSE>[0],
  run: (emit: (e: ProgressEvent) => void) => Promise<void>,
) {
  return streamSSE(c, async (stream) => {
    try {
      await run((e) => {
        stream.writeSSE({
          event: e.type,
          data: JSON.stringify(e),
        });
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Action failed";
      stream.writeSSE({
        event: "error",
        data: JSON.stringify({ type: "error", message }),
      });
    }
  });
}

actionsApp.post("/api/actions/delete", async (c) => {
  const body = await c.req.json<{ path: string }>();
  if (!body.path) return c.json({ error: "path is required" }, 400);

  return streamAction(c, async (emit) => {
    await deletePath(body.path, emit);
  });
});

actionsApp.post("/api/actions/rename", async (c) => {
  const body = await c.req.json<{ path: string; newPath: string }>();
  if (!body.path || !body.newPath) {
    return c.json({ error: "path and newPath are required" }, 400);
  }

  return streamAction(c, async (emit) => {
    await renamePath(body.path, body.newPath, emit);
  });
});

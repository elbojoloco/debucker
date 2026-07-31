import { join } from "path";

const projectRoot = join(import.meta.dir, "..");
const API_PORT = 3847;

/** Stop a stale API listener so `bun run dev` can bind the port. */
async function killListenerOnPort(port: number): Promise<void> {
  const proc = Bun.spawn(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const text = (await new Response(proc.stdout).text()).trim();
  await proc.exited;
  if (!text) return;

  const pids = [...new Set(text.split("\n").map((s) => Number(s.trim())).filter(Boolean))];
  for (const pid of pids) {
    if (pid === process.pid) continue;
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }

  await Bun.sleep(400);

  for (const pid of pids) {
    if (pid === process.pid) continue;
    try {
      process.kill(pid, 0);
      process.kill(pid, "SIGKILL");
    } catch {
      /* gone */
    }
  }
}

await killListenerOnPort(API_PORT);

const api = Bun.spawn(["bun", "run", join(projectRoot, "src/server/api.ts")], {
  cwd: projectRoot,
  stdout: "inherit",
  stderr: "inherit",
});

const vite = Bun.spawn(
  ["bunx", "vite", "--config", join(projectRoot, "vite.config.ts")],
  {
    cwd: projectRoot,
    stdout: "inherit",
    stderr: "inherit",
  },
);

console.log("\n  debucker dev");
console.log("  UI  → http://127.0.0.1:5173");
console.log(`  API → http://127.0.0.1:${API_PORT}\n`);

function shutdown() {
  api.kill();
  vite.kill();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

const [apiCode] = await Promise.all([api.exited, vite.exited]);

if (apiCode !== 0) {
  console.error(`\nAPI exited with code ${apiCode} (port ${API_PORT} may still be in use).`);
  vite.kill();
  process.exit(apiCode ?? 1);
}

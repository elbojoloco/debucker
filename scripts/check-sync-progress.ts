/**
 * Self-check: sync progress counts flushed rows, not batch capacity.
 * Run: bun run scripts/check-sync-progress.ts
 */
function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const BATCH_SIZE = 500;

/** Mirror of flush counting in bucket-sync.ts */
function simulateListed(objectCount: number): number[] {
  const progress: number[] = [];
  let listed = 0;
  let batch = 0;
  for (let i = 0; i < objectCount; i++) {
    batch++;
    if (batch >= BATCH_SIZE) {
      listed += batch;
      batch = 0;
      progress.push(listed);
    }
  }
  if (batch > 0) {
    listed += batch;
    progress.push(listed);
  }
  return progress;
}

const steps = simulateListed(10230);
assert(steps.at(-1) === 10230, `final should be 10230, got ${steps.at(-1)}`);
assert(
  !steps.includes(10500),
  "must not emit ceil(n/500)*500 padding",
);
assert(steps.includes(10000), "full batches still emit");
assert(
  steps.filter((n) => n % 500 !== 0).length === 1,
  "only final progress may be non-multiple of 500",
);

console.log("ok");

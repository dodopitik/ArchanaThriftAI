/**
 * Background sync worker entrypoint. Run on a VPS or as a scheduled process — NOT inside
 * the Next.js request lifecycle. Claims and processes sync_jobs (stock_push, order_pull,
 * reconcile) with retry/backoff and a dead-letter lane.
 *
 * Usage:
 *   npx tsx scripts/sync-worker.ts            # run continuously
 *   npx tsx scripts/sync-worker.ts --once     # process one batch and exit (cron-friendly)
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
 */
import { randomUUID } from "node:crypto";
import { runOnce, runWorker, workerClient, requeueStaleJobs } from "../lib/sync-worker";

async function main() {
  const once = process.argv.includes("--once");
  const db = workerClient();
  if (!db) {
    console.error("Supabase tidak terkonfigurasi: set NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }
  const workerId = randomUUID();
  console.log(`[worker ${workerId}] mulai${once ? " (mode --once)" : ""}...`);

  if (once) {
    const requeued = await requeueStaleJobs({ db, workerId });
    const processed = await runOnce({ db, workerId });
    console.log(`[worker ${workerId}] selesai: ${processed} job diproses, ${requeued.moved} job macet di-requeue.`);
    process.exit(0);
  }

  const control = { stop: false };
  process.on("SIGINT", () => { control.stop = true; });
  process.on("SIGTERM", () => { control.stop = true; });
  await runWorker({ db, workerId, signal: control });
  console.log(`[worker ${workerId}] berhenti.`);
  process.exit(0);
}

main().catch((e) => {
  console.error("[worker] fatal:", e instanceof Error ? e.message : e);
  process.exit(1);
});

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { availableStock } from "@/lib/stock";
import { pullOrdersForAccount } from "@/lib/shopee/pull";

/**
 * P4 sync worker. Claims jobs from public.sync_jobs atomically (claim_sync_jobs RPC),
 * dispatches by kind, and records outcome with retry/backoff and a dead-letter lane.
 *
 * Safety model (parallel lane):
 *  - Never reads or mutates hats, sales, profit, or HPP.
 *  - External marketplace mutations (pushing stock to Shopee) are NOT automated here.
 *    They require an approved listing_draft and are executed only by an explicit,
 *    approval-gated action. stock_push jobs reconcile local derived stock only.
 */
export type WorkerDeps = {
  db: SupabaseClient;
  workerId: string;
  batchSize?: number;
  leaseSeconds?: number;
  pullOrders?: typeof pullOrdersForAccount;
  sleep?: (ms: number) => Promise<void>;
};

const DEFAULT_SLEEP = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A row from public.sync_jobs as the worker sees it. */
export type SyncJob = {
  id: string;
  workspace_id: string;
  kind: string;
  payload: Record<string, unknown>;
  status: string;
  attempts: number;
  max_attempts: number;
  run_at: string;
  last_error: string | null;
  idempotency_key?: string | null;
  created_at?: string;
  updated_at?: string;
};

function backoffMs(attempts: number) {
  return Math.min(1000 * 2 ** Math.max(0, attempts - 1), 60_000);
}

/** Requeue jobs stuck in 'processing' past the lease (worker died mid-flight). */
export async function requeueStaleJobs(deps: WorkerDeps) {
  const { data, error } = await deps.db.rpc("requeue_stale_sync_jobs", { p_lease_seconds: deps.leaseSeconds ?? 120 });
  if (error) return { ok: false as const, moved: 0 };
  return { ok: true as const, moved: Number(data ?? 0) };
}

/** Claim up to batchSize due jobs and flip them to 'processing' atomically. */
export async function claimJobs(deps: WorkerDeps) {
  const { data, error } = await deps.db.rpc("claim_sync_jobs", {
    p_worker: deps.workerId,
    p_limit: deps.batchSize ?? 10,
  });
  if (error) return { ok: false as const, jobs: [] as SyncJob[] };
  return { ok: true as const, jobs: (data ?? []) as SyncJob[] };
}

async function finishJob(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
  await db.from("sync_jobs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
}

async function failJob(deps: WorkerDeps, job: SyncJob, message: string) {
  const attempts = Number(job.attempts ?? 0);
  const max = Number(job.max_attempts ?? 5);
  if (attempts >= max) {
    await finishJob(deps.db, job.id, { status: "dead", last_error: message });
    return;
  }
  const delay = backoffMs(attempts);
  await finishJob(deps.db, job.id, {
    status: "pending",
    last_error: message,
    run_at: new Date(Date.now() + delay).toISOString(),
  });
}

/**
 * stock_push: reconcile derived available stock for a mapping from the append-only
 * stock_movements audit trail. Records the computed value on the job payload so the
 * operator can review before any external push is approved.
 */
async function processStockPush(deps: WorkerDeps, job: SyncJob) {
  const mappingId = job.payload?.mapping_id;
  if (!mappingId) throw new Error("stock_push job missing mapping_id");
  const { data: movements, error } = await deps.db
    .from("stock_movements").select("reason,change")
    .eq("workspace_id", job.workspace_id).eq("mapping_id", mappingId);
  if (error) throw new Error("gagal membaca stock_movements");
  const available = availableStock(movements ?? []);
  await finishJob(deps.db, job.id, {
    status: "done",
    last_error: null,
    payload: { ...job.payload, derived_available: available, reconciled_at: new Date().toISOString() },
  });
}

/** order_pull: reuse the same atomic order-ingest path as the HTTP route. */
async function processOrderPull(deps: WorkerDeps, job: SyncJob) {
  const accountId = job.payload?.account_id;
  if (!accountId) throw new Error("order_pull job missing account_id");
  const pull = deps.pullOrders ?? pullOrdersForAccount;
  const result = await pull(deps.db as unknown as Parameters<NonNullable<WorkerDeps["pullOrders"]>>[0], job.workspace_id, String(accountId));
  if (!result.ok) throw new Error("order_pull gagal: " + result.outcome);
  await finishJob(deps.db, job.id, { status: "done", last_error: null });
}

/**
 * reconcile: validate stock invariants per mapping (derived availability must never be
 * negative). Reports discrepancies on the job payload. Never auto-fixes.
 */
async function processReconcile(deps: WorkerDeps, job: SyncJob) {
  const { data: movements, error } = await deps.db
    .from("stock_movements").select("mapping_id,reason,change")
    .eq("workspace_id", job.workspace_id);
  if (error) throw new Error("gagal membaca stock_movements");
  const byMapping = new Map<string, { reason: string; change: number }[]>();
  for (const m of movements ?? []) {
    const key = String(m.mapping_id);
    const list = byMapping.get(key) ?? [];
    list.push({ reason: String(m.reason), change: Number(m.change) });
    byMapping.set(key, list);
  }
  const negative: string[] = [];
  for (const [mappingId, list] of byMapping) {
    if (availableStock(list) < 0) negative.push(mappingId);
  }
  await finishJob(deps.db, job.id, {
    status: "done",
    last_error: negative.length ? `negative stock: ${negative.join(",")}` : null,
    payload: { ...job.payload, mappings_checked: byMapping.size, negative, reconciled_at: new Date().toISOString() },
  });
}

/** Process a single claimed job; routes by kind and records outcome. */
export async function processJob(deps: WorkerDeps, job: SyncJob) {
  try {
    if (job.kind === "stock_push") await processStockPush(deps, job);
    else if (job.kind === "order_pull") await processOrderPull(deps, job);
    else if (job.kind === "reconcile") await processReconcile(deps, job);
    else await finishJob(deps.db, job.id, { status: "dead", last_error: "unknown kind: " + job.kind });
  } catch (e) {
    await failJob(deps, job, e instanceof Error ? e.message : String(e));
  }
}

/**
 * One pass of the worker loop: requeue stale jobs, claim a batch, process each.
 * Returns the number of jobs processed this pass.
 */
export async function runOnce(deps: WorkerDeps) {
  await requeueStaleJobs(deps);
  const claimed = await claimJobs(deps);
  if (!claimed.ok || !claimed.jobs.length) return 0;
  for (const job of claimed.jobs) {
    await processJob(deps, job);
  }
  return claimed.jobs.length;
}

/**
 * Continuous worker loop. Polls for jobs until stopped. Designed to be run as a
 * long-lived process (VPS/cron) — it is NOT part of the Next.js request lifecycle.
 */
export async function runWorker(deps: WorkerDeps & { pollIntervalMs?: number; signal?: { stop: boolean } }) {
  const poll = deps.pollIntervalMs ?? 2000;
  const sleep = deps.sleep ?? DEFAULT_SLEEP;
  const control = deps.signal ?? { stop: false };
  while (!control.stop) {
    const processed = await runOnce(deps);
    if (processed === 0) await sleep(poll);
  }
}

/** Build a service-role worker client from environment. Returns null if not configured. */
export function workerClient(env: NodeJS.Dict<string> = process.env): SupabaseClient | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}


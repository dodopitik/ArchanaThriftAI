import assert from "node:assert/strict";
import test from "node:test";

const OWNER = "00000000-0000-4000-a000-000000000001";
const MAPPING = "00000000-0000-4000-a000-000000000010";

type JobRow = {
  id: string; workspace_id: string; kind: string; payload: Record<string, unknown>;
  status: string; attempts: number; max_attempts: number; run_at: string;
  last_error: string | null; idempotency_key: string; created_at: string; updated_at: string;
};
type MovementRow = { id: string; workspace_id: string; mapping_id: string; order_id: string | null; reason: string; change: number; ref: string | null; created_at: string };
type Row = JobRow | MovementRow;

// Minimal in-memory PostgREST fixture covering the tables/RPCs the worker uses.
function makeDb() {
  const jobs: JobRow[] = [];
  const movements: MovementRow[] = [];
  const seen: string[] = [];
  const parseEq = (qs: URLSearchParams) => {
    const out: Record<string, string> = {};
    for (const [col, val] of qs.entries()) {
      if (col === "select" || col === "order" || col === "limit") continue;
      const m = /^eq\.(.*)$/.exec(val);
      if (m) out[col] = m[1];
    }
    return out;
  };
  const match = (row: Row, eq: Record<string, string>) =>
    Object.entries(eq).every(([k, v]) => String((row as Record<string, unknown>)[k]) === v);

  async function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method.toUpperCase();
    const accept = (req.headers.get("accept") || "").toLowerCase();
    const single = /pgrst\.object/.test(accept);
    const eq = parseEq(url.searchParams);
    const table = path.split("/").pop() || "";
    seen.push(method + " " + path);

    if (path.endsWith("/rpc/claim_sync_jobs") && method === "POST") {
      const body = await req.json();
      const limit = Math.min(Math.max(1, Number(body.p_limit ?? 10)), 100);
      const now = Date.now();
      const due = jobs
        .filter((j) => j.status === "pending" && Date.parse(j.run_at) <= now)
        .sort((a, b) => Date.parse(a.run_at) - Date.parse(b.run_at))
        .slice(0, limit);
      for (const j of due) {
        j.status = "processing";
        j.attempts += 1;
        j.updated_at = new Date().toISOString();
      }
      return Response.json(due);
    }
    if (path.endsWith("/rpc/requeue_stale_sync_jobs") && method === "POST") {
      const body = await req.json();
      const lease = Math.max(Number(body.p_lease_seconds ?? 120), 30);
      const cutoff = Date.now() - lease * 1000;
      let moved = 0;
      for (const j of jobs) {
        if (j.status === "processing" && Date.parse(j.updated_at) < cutoff) {
          j.status = "pending";
          j.run_at = new Date().toISOString();
          j.updated_at = new Date().toISOString();
          moved++;
        }
      }
      return Response.json(moved);
    }
    if (table === "stock_movements" && method === "GET" && path.endsWith("/stock_movements")) {
      const rows = movements.filter((r) => match(r, eq));
      return Response.json(single ? rows[0] ?? null : rows);
    }
    if (table === "sync_jobs" && method === "PATCH" && path.endsWith("/sync_jobs")) {
      const body = await req.json();
      let first: JobRow | null = null;
      for (const j of jobs) {
        if (match(j, eq)) {
          Object.assign(j, body);
          if (!first) first = j;
        }
      }
      return Response.json(single ? first : first ? [first] : []);
    }
    throw new Error("Unexpected fixture request: " + method + " " + path + "?" + url.searchParams);
  }

  return { jobs, movements, fetch, seen };
}

let activeFixture: ReturnType<typeof makeDb> | null = null;
let mockRegistered = false;

function setup() {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  const db = makeDb();
  activeFixture = db;
  // Register the mock once; it always reads the *current* fixture so re-setup works.
  if (!mockRegistered) {
    const dispatcher = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const fx = activeFixture;
      if (!fx) throw new Error("No active fixture for fetch");
      return fx.fetch(input, init);
    };
    test.mock.method(globalThis, "fetch", dispatcher);
    mockRegistered = true;
  }
  return db;
}

// Build a real SupabaseClient; its requests land on the global fetch mock above.
async function adapter() {
  const { workerClient } = await import("../lib/sync-worker");
  const client = workerClient({ NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-admin" });
  assert.ok(client, "worker client built");
  return client!;
}

function seedMovement(mappingId: string, reason: string, change: number): MovementRow {
  return { id: crypto.randomUUID(), workspace_id: OWNER, mapping_id: mappingId, order_id: null, reason, change, ref: null, created_at: new Date().toISOString() };
}

function seedJob(kind: string, payload: Record<string, unknown>, overrides: Record<string, unknown> = {}): JobRow {
  return {
    id: crypto.randomUUID(), workspace_id: OWNER, kind, payload,
    status: "pending", attempts: 0, max_attempts: 5,
    run_at: new Date(Date.now() - 1000).toISOString(), last_error: null,
    idempotency_key: crypto.randomUUID(), created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(), ...overrides,
  };
}

test("stock_push reconciles derived availability and marks job done", async () => {
  const db = setup();
  db.movements.push(
    seedMovement(MAPPING, "adjustment", 5),
    seedMovement(MAPPING, "reserved", -2),
    seedMovement(MAPPING, "released", 1),
  );
  const job = seedJob("stock_push", { mapping_id: MAPPING });
  db.jobs.push(job);
  const client = await adapter();
  const { runOnce } = await import("../lib/sync-worker");
  const processed = await runOnce({ db: client, workerId: "w1" });
  assert.equal(processed, 1);
  const done = db.jobs.find((j) => j.id === job.id)!;
  assert.equal(done.status, "done");
  assert.equal(done.payload.derived_available, 4, "5 - 2 + 1 = 4");
});

test("worker claims only due pending jobs and skips future ones", async () => {
  const db = setup();
  db.movements.push(seedMovement(MAPPING, "adjustment", 1));
  const dueJob = seedJob("stock_push", { mapping_id: MAPPING });
  const futureJob = seedJob("stock_push", { mapping_id: MAPPING }, { run_at: new Date(Date.now() + 60000).toISOString() });
  db.jobs.push(dueJob, futureJob);
  const client = await adapter();
  const { runOnce } = await import("../lib/sync-worker");
  const processed = await runOnce({ db: client, workerId: "w1" });
  assert.equal(processed, 1, "only the due job is processed");
  assert.equal(db.jobs.find((j) => j.id === dueJob.id)!.status, "done");
  assert.equal(db.jobs.find((j) => j.id === futureJob.id)!.status, "pending");
});

test("reconcile flags negative derived stock without crashing", async () => {
  const db = setup();
  db.movements.push(seedMovement(MAPPING, "reserved", -3)); // nothing to reserve -> negative
  const job = seedJob("reconcile", {});
  db.jobs.push(job);
  const client = await adapter();
  const { runOnce } = await import("../lib/sync-worker");
  await runOnce({ db: client, workerId: "w1" });
  const done = db.jobs.find((j) => j.id === job.id)!;
  assert.equal(done.status, "done");
  assert.match(String(done.last_error ?? ""), /negative stock/, "negative mapping reported");
});

test("order_pull job delegates to the shared pull helper", async () => {
  const db = setup();
  const accountId = "00000000-0000-4000-a000-0000000000aa";
  const job = seedJob("order_pull", { account_id: accountId });
  db.jobs.push(job);
  const client = await adapter();
  const calls: string[] = [];
  const pullOrders = async (_db: unknown, owner: string, id: string) => {
    calls.push(id);
    assert.equal(owner, OWNER);
    return { ok: true as const, outcome: "imported", imported: 2 };
  };
  const { runOnce } = await import("../lib/sync-worker");
  await runOnce({ db: client, workerId: "w1", pullOrders });
  assert.deepEqual(calls, [accountId]);
  assert.equal(db.jobs.find((j) => j.id === job.id)!.status, "done");
});

test("failing job retries with backoff then goes dead after max attempts", async () => {
  const db = setup();
  const job = seedJob("stock_push", {}, { attempts: 5, max_attempts: 5 }); // last attempt, no mapping_id
  db.jobs.push(job);
  const client = await adapter();
  const { runOnce } = await import("../lib/sync-worker");
  const noSleep = async () => {};
  await runOnce({ db: client, workerId: "w1", sleep: noSleep });
  const finished = db.jobs.find((j) => j.id === job.id)!;
  assert.equal(finished.status, "dead", "exhausted job moves to dead-letter lane");
  assert.ok(finished.last_error, "error recorded");
});

test("stale processing jobs are requeued before claiming", async () => {
  const db = setup();
  db.movements.push(seedMovement(MAPPING, "adjustment", 1));
  const stale = seedJob("stock_push", { mapping_id: MAPPING }, {
    status: "processing", updated_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  });
  db.jobs.push(stale);
  const client = await adapter();
  const { runOnce } = await import("../lib/sync-worker");
  const processed = await runOnce({ db: client, workerId: "w1", leaseSeconds: 30 });
  assert.equal(processed, 1, "stale job was requeued and then processed");
  assert.equal(db.jobs.find((j) => j.id === stale.id)!.status, "done");
});


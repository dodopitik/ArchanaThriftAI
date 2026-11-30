import assert from "node:assert/strict";
import test from "node:test";

// In-memory Supabase REST fixture. Mimics PostgREST query semantics so the
// route handlers exercise the same code paths they use in production.
function makeDb() {
  const tables: Record<string, Record<string, unknown>[]> = {
    product_mappings: [],
    listing_drafts: [],
    approvals: [],
  };
  const parseEq = (qs: URLSearchParams) => {
    const out: Record<string, string> = {};
    for (const [col, val] of qs.entries()) {
      if (col === "select" || col === "order" || col === "limit") continue;
      const m = /^eq\.(.*)$/.exec(val);
      if (m) out[col] = m[1];
    }
    return out;
  };
  const match = (row: Record<string, unknown>, eq: Record<string, string>) =>
    Object.entries(eq).every(([k, v]) => String(row[k]) === v);
  const findRows = (table: string, eq: Record<string, string>) =>
    tables[table].filter((r) => match(r, eq));

  return {
    tables,
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const req = new Request(input, init);
      const url = new URL(req.url);
      const path = url.pathname;
      const method = req.method.toUpperCase();
      const prefer = (req.headers.get("prefer") || "").toLowerCase();
      const accept = (req.headers.get("accept") || "").toLowerCase();
      const single = /single/.test(prefer) || /pgrst\.object/.test(accept);
      const eq = parseEq(url.searchParams);
      const table = path.split("/").pop() || "";

      if (path === "/auth/v1/user") {
        return Response.json({ id: OWNER, app_metadata: {}, aud: "authenticated" });
      }

      if (method === "GET" && tables[table]) {
        const rows = findRows(table, eq);
        return Response.json(single ? rows[0] ?? null : rows);
      }

      if (method === "POST" && tables[table]) {
        const body = await req.json();
        const row = {
          id: body.id ?? crypto.randomUUID(),
          ...body,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        tables[table].push(row);
        return Response.json(single ? row : [row], { status: 201 });
      }

      if (method === "PATCH" && tables[table]) {
        const body = await req.json();
        let first: Record<string, unknown> | null = null;
        for (const row of tables[table]) {
          if (match(row, eq)) {
            Object.assign(row, body);
            if (!first) first = row;
          }
        }
        return Response.json(single ? first : first ? [first] : []);
      }

      throw new Error("Unexpected fixture request: " + method + " " + url.origin + path + "?" + url.searchParams);
    },
  };
}

const OWNER = "00000000-0000-4000-a000-000000000001";
const MAPPING_ID = "00000000-0000-4000-a000-000000000002";
const ACCOUNT_ID = "00000000-0000-4000-a000-000000000003";

function setup() {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-publishable",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  const db = makeDb();
  db.tables.product_mappings.push({
    id: MAPPING_ID,
    workspace_id: OWNER,
    inventory_id: "00000000-0000-4000-a000-000000000010",
    listing_id: "00000000-0000-4000-a000-000000000011",
    account_id: ACCOUNT_ID,
    mapping_status: "confirmed",
  });
  test.mock.method(globalThis, "fetch", db.fetch.bind(db));
  return db;
}

const payload = { title: "Topi Baru", price: 75000, stock: 2, currency: "IDR", attributes: {} };
const headers = { authorization: "Bearer synthetic", "Content-Type": "application/json" };

async function createDraft() {
  const drafts = await import("../app/api/shopee/drafts/route");
  const res = await drafts.POST(new Request("https://stage.invalid/api/shopee/drafts", {
    method: "POST", headers,
    body: JSON.stringify({ mapping_id: MAPPING_ID, account_id: ACCOUNT_ID, title: payload.title, price: payload.price, stock: payload.stock }),
  }));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.ok(body.draft?.id, "draft id returned");
  assert.equal(body.approval?.status, "pending");
  return body;
}

async function decide(id: string, decision: string) {
  const approvals = await import("../app/api/approvals/route");
  return approvals.POST(new Request("https://stage.invalid/api/approvals", {
    method: "POST", headers, body: JSON.stringify({ id, decision }),
  }));
}

test("draft requires confirmed mapping and owner approval is one-time", async () => {
  setup();
  const { draft, approval } = await createDraft();
  assert.equal(draft.status, "draft");

  // First decision succeeds.
  const first = await decide(approval.id, "approved");
  assert.equal(first.status, 200);
  assert.equal((await first.json()).approval.status, "approved");

  // Approving the SAME approval again must be rejected (one-time consumption).
  const second = await decide(approval.id, "approved");
  assert.equal(second.status, 409);
});

test("rejecting a draft approval marks it rejected", async () => {
  setup();
  const { approval } = await createDraft();
  const res = await decide(approval.id, "rejected");
  assert.equal(res.status, 200);
  assert.equal((await res.json()).approval.status, "rejected");
});

test("expired approval cannot be decided", async () => {
  const db = setup();
  const { approval } = await createDraft();
  for (const row of db.tables.approvals) {
    if (row.id === approval.id) row.expires_at = new Date(Date.now() - 1000).toISOString();
  }
  const res = await decide(approval.id, "approved");
  assert.equal(res.status, 409);
});

test("payload tampering invalidates the approval", async () => {
  const db = setup();
  const { draft, approval } = await createDraft();
  // Attacker edits the draft payload after approval was requested.
  for (const row of db.tables.listing_drafts) {
    if (row.id === draft.id) row.payload = { ...payload, price: 1 };
  }
  const res = await decide(approval.id, "approved");
  assert.equal(res.status, 409);
});

test("staff (non-owner) cannot create drafts", async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-publishable",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  const STAFF = "00000000-0000-4000-a000-000000000099";
  // Staff: created_by points to owner, so workspaceUserId = OWNER but id != OWNER.
  test.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = new URL(new Request(input).url);
    if (url.pathname === "/auth/v1/user") {
      return Response.json({ id: STAFF, app_metadata: { created_by: OWNER }, aud: "authenticated" });
    }
    throw new Error("Unexpected staff request");
  });
  const drafts = await import("../app/api/shopee/drafts/route");
  const res = await drafts.POST(new Request("https://stage.invalid/api/shopee/drafts", {
    method: "POST", headers,
    body: JSON.stringify({ mapping_id: MAPPING_ID, account_id: ACCOUNT_ID, title: "X", price: 1, stock: 1 }),
  }));
  assert.equal(res.status, 403);
});

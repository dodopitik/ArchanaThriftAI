import assert from "node:assert/strict";
import test from "node:test";
import { SANDBOX_API } from "../lib/shopee/sandbox";

test("marketplace overview aggregates account and listing metrics from the database", async () => {
  const id = "00000000-0000-4000-a000-000000000001";
  const rows = {
    marketplace_accounts: [{ id: "acc-1", health: "healthy", checked_at: "2026-12-01T00:00:00Z" }],
    marketplace_listings: [
      { id: "l1", account_id: "acc-1", item_status: "NORMAL", price: 50000, synced_at: "2026-12-01T01:00:00Z" },
      { id: "l2", account_id: "acc-1", item_status: "UNLIST", price: 60000, synced_at: "2026-12-01T02:00:00Z" },
    ],
    marketplace_api_logs: [{ id: "log-1" }, { id: "log-2" }, { id: "log-3" }],
  } as Record<string, Array<Record<string, unknown>>>;
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(new Request(input, init).url);
    if (url.pathname === "/auth/v1/user") {
      return Response.json({ id, app_metadata: {}, aud: "authenticated" });
    }
    const table = Object.keys(rows).find((key) => url.pathname.endsWith("/" + key));
    assert.ok(table, "unexpected query target");
    assert.equal(url.searchParams.get("workspace_id"), "eq." + id);
    return Response.json(rows[table!]);
  };
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  test.mock.method(globalThis, "fetch", proxy);
  const overview = await import("../app/api/shopee/overview/route");
  const response = await overview.GET(new Request("https://stage.invalid/api/shopee/overview", { headers: { authorization: "Bearer synthetic" } }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.connectedStores, 1);
  assert.equal(body.healthyStores, 1);
  assert.equal(body.totalListings, 2);
  assert.equal(body.activeListings, 1);
  assert.equal(body.inactiveListings, 1);
  assert.equal(body.unmappedProducts, 2);
  assert.equal(body.apiLogCount, 3);
  assert.equal(body.lastSyncAt, "2026-12-01T02:00:00Z");
});

test("item import pages the catalogue and stores a snapshot", async () => {
  const origin = "https://stage.invalid";
  const owner = "00000000-0000-4000-a000-000000000001";
  const accountId = "00000000-0000-4000-a000-000000000002";
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin", SHOPEE_ENV: "sandbox", SHOPEE_API_BASE_URL: SANDBOX_API,
    SHOPEE_PARTNER_ID: "123", SHOPEE_PARTNER_KEY: "fixture-key",
    SHOPEE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SHOPEE_REDIRECT_URL: origin + "/api/shopee/callback", VERCEL_ENV: "preview",
  });
  const { sealTokens, sandboxConfig } = await import("../lib/shopee/sandbox");
  const config = sandboxConfig()!;
  const account: Record<string, unknown> = {
    id: accountId, workspace_id: owner, platform: "shopee", environment: "sandbox", shop_id: "42",
    token_ciphertext: sealTokens(config, owner, "42",
      { access: "dummy-access", refresh: "dummy-refresh", expiresAt: new Date(Date.now() + 3600_000).toISOString() }),
    expires_at: new Date(Date.now() + 3600_000).toISOString(), revision: "00000000-0000-4000-a000-000000000003",
    refresh_started_at: null, health: "healthy", checked_at: null,
  };
  const saved: Array<Record<string, unknown>> = [];
  let listCalls = 0;
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
    if (url.origin === SANDBOX_API && path === "/api/v2/product/get_item_list") {
      listCalls++;
      return Response.json({ response: { item: [{ item_id: 7001 }, { item_id: 7002 }], has_next_page: false } });
    }
    if (url.origin === SANDBOX_API && path === "/api/v2/product/get_item_base_info") {
      return Response.json({ response: { item_list: [
        { item_id: 7001, item_name: "Topi A", item_sku: "SKU-A", item_status: "NORMAL", price_info: { current_price: 50000, currency: "IDR" }, stock_info: { current_stock: 1 } },
        { item_id: 7002, item_name: "Topi B", item_sku: "SKU-B", item_status: "UNLIST", price_info: { current_price: 60000, currency: "IDR" }, stock_info: { current_stock: 0 } },
      ] } });
    }
    if (path === "/auth/v1/user") return Response.json({ id: owner, app_metadata: {}, aud: "authenticated" });
    if (path.endsWith("/marketplace_accounts") && url.searchParams.get("select") === "*") return Response.json([account]);
    if (path.endsWith("/marketplace_listings") && req.method === "DELETE") return new Response(null, { status: 204 });
    if (path.endsWith("/marketplace_listings") && req.method === "POST") {
      saved.push(...(await req.json()));
      return new Response(null, { status: 201 });
    }
    if (path.endsWith("/marketplace_api_logs")) return new Response(null, { status: 201 });
    throw new Error("Unexpected fixture request to " + url.origin + path);
  };
  test.mock.method(globalThis, "fetch", proxy);
  const items = await import("../app/api/shopee/items/route");
  const response = await items.POST(new Request(origin + "/api/shopee/items", {
    method: "POST", headers: { authorization: "Bearer synthetic", "Content-Type": "application/json" }, body: JSON.stringify({ id: accountId }),
  }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.imported, 2);
  assert.equal(listCalls, 1);
  assert.equal(saved.length, 2);
  assert.equal(saved[0].item_id, "7001");
  assert.equal(saved[0].stock, 1);
});

import assert from "node:assert/strict";
import test from "node:test";
import { SANDBOX_API } from "../lib/shopee/sandbox";
import { availableStock } from "../lib/stock";

test("derived stock holds units on reservation and restores them on release", () => {
  const movements = [
    { reason: "reserved", change: -2 },
    { reason: "reserved", change: -1 },
    { reason: "released", change: 1 },
    { reason: "adjustment", change: 5 },
  ];
  assert.equal(availableStock(movements), 3, "5 adjustment - 3 held + 1 released = 3");
  assert.equal(availableStock([{ reason: "fulfilled", change: -2 }]), 0, "fulfilled holds nothing extra");
});

test("order import ingests parent and items atomically and is idempotent", async () => {
  const origin = "https://stage.invalid";
  const owner = "00000000-0000-4000-a000-000000000001";
  const accountId = "00000000-0000-4000-a000-000000000002";
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "SI_SECRET_APIKEY_VFR62V4V",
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
  const ingested: Array<Record<string, unknown>> = [];
  let rpcCalls = 0;
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
    if (url.origin === SANDBOX_API && path === "/api/v2/order/get_order_list") {
      return Response.json({ response: { order_list: [{ order_sn: "SN1001", order_status: "READY_TO_SHIP" }], more: false } });
    }
    if (url.origin === SANDBOX_API && path === "/api/v2/order/get_order_detail") {
      return Response.json({ response: { order_list: [{
        order_sn: "SN1001", order_status: "READY_TO_SHIP", total_amount: 75000, currency: "IDR",
        buyer_username: "pembeli1", pay_time: Math.floor(Date.now() / 1000) - 3600,
        item_list: [
          { item_id: 7001, model_id: 1, item_name: "Topi A", model_sku: "SKU-A", quantity: 1, model_discounted_price: 50000 },
          { item_id: 7002, model_id: 2, item_name: "Topi B", model_sku: "SKU-B", quantity: 1, model_discounted_price: 25000 },
        ],
      }] } });
    }
    if (path === "/auth/v1/user") return Response.json({ id: owner, app_metadata: {}, aud: "authenticated" });
    if (path.endsWith("/marketplace_accounts") && url.searchParams.get("select") === "*") return Response.json([account]);
    if (path.endsWith("/rpc/ingest_marketplace_order") && req.method === "POST") {
      rpcCalls++;
      const body = await req.json();
      ingested.push(body);
      return Response.json("00000000-0000-4000-a000-0000000000cc");
    }
    if (path.endsWith("/marketplace_api_logs")) return new Response(null, { status: 201 });
    throw new Error("Unexpected fixture request to " + url.origin + path);
  };
  test.mock.method(globalThis, "fetch", proxy);
  const orders = await import("../app/api/shopee/orders/route");
  const headers = { authorization: "Bearer synthetic", "Content-Type": "application/json" };
  const run = () => orders.POST(new Request(origin + "/api/shopee/orders", { method: "POST", headers, body: JSON.stringify({ id: accountId }) }));
  const first = await run();
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { imported: 1 });
  assert.equal(rpcCalls, 1, "single atomic ingest per order");
  assert.equal(ingested[0].p_order_sn, "SN1001");
  assert.equal((ingested[0].p_items as unknown[]).length, 2, "parent and items travel together in one transaction");
  const second = await run();
  assert.equal(second.status, 200);
  assert.equal((await second.json()).imported, 1, "re-import re-upserts the same order_sn without duplicating");
  assert.equal(ingested.length, 2, "two ingest calls for the same order_sn (idempotent upsert inside the RPC)");
});

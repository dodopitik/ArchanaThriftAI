import assert from "node:assert/strict";
import test from "node:test";

test("analytics aggregates legacy sales, expenses and marketplace revenue from real rows", async () => {
  const owner = "00000000-0000-4000-a000-000000000001";
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "SI_SECRET_APIKEY_1N3CD12G",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  const hats = [
    { id: "h1", status: "SOLD", sold_price: 80000, cost_price: 50000, created_at: "2026-11-20T00:00:00Z" },
    { id: "h2", status: "SOLD", sold_price: 60000, cost_price: 40000, created_at: "2026-11-21T00:00:00Z" },
    { id: "h3", status: "AVAILABLE", sold_price: null, cost_price: 30000, created_at: "2026-11-22T00:00:00Z" },
  ];
  const expenses = [
    { id: "e1", amount: 20000, expense_date: "2026-11-25" },
    { id: "e2", amount: 10000, expense_date: "2026-11-26" },
  ];
  const orders = [
    { order_status: "READY_TO_SHIP", total_amount: 75000, currency: "IDR", synced_at: "2026-12-01T00:00:00Z" },
  ];
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(new Request(input, init).url), path = url.pathname;
    if (path === "/auth/v1/user") return Response.json({ id: owner, app_metadata: {}, aud: "authenticated" });
    if (path.endsWith("/hats")) return Response.json(url.searchParams.has("id") ? [] : hats);
    if (path.endsWith("/expenses")) return Response.json(url.searchParams.has("id") ? [] : expenses);
    if (path.endsWith("/marketplace_orders")) return Response.json(orders);
    throw new Error("Unexpected fixture request to " + url.origin + path);
  };
  test.mock.method(globalThis, "fetch", proxy);
  const analytics = await import("../app/api/analytics/route");
  const response = await analytics.GET(new Request("https://stage.invalid/api/analytics", { headers: { authorization: "Bearer synthetic" } }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sales.unitsSold, 2);
  assert.equal(body.sales.revenue, 140000);
  assert.equal(body.sales.costOfGoodsSold, 90000);
  assert.equal(body.sales.grossProfit, 50000);
  assert.equal(body.sales.inventoryValue, 30000);
  assert.equal(body.expenses.total, 30000);
  assert.equal(body.profit.net, 20000, "gross 50000 - expenses 30000");
  assert.equal(body.marketplace.revenue, 75000);
  assert.equal(body.marketplace.fees, null, "fees stay null until settlement data is real");
  assert.equal(body.marketplace.comparison.legacyRevenue, 140000);
  assert.equal(body.marketplace.comparison.marketplaceRevenue, 75000);
});

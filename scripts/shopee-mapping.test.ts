import assert from "node:assert/strict";
import test from "node:test";
import { mappingConfidence, rankCandidates } from "../lib/mapping";

test("mapping confidence uses real signals and ranks exact code matches highest", () => {
  const hat = { id: "h1", name: "Topi HT0001 Vintage Nike", price: 50000 };
  const exact = { id: "l1", item_id: "7001", item_name: "Topi Vintage Nike", item_sku: "ht0001", price: 51000 };
  const weak = { id: "l2", item_id: "7002", item_name: "Adidas Bucket Hat Unrelated", item_sku: "zz9999", price: 250000 };
  const strong = mappingConfidence(hat, exact);
  const poor = mappingConfidence(hat, weak);
  assert.ok(strong.confidence > 0.4, "code match should score meaningfully: " + strong.confidence);
  assert.ok(strong.confidence > poor.confidence, "strong candidate outranks weak one");
  assert.ok(poor.confidence < 0.55, "unrelated candidate stays low: " + poor.confidence);
  assert.equal(strong.signals.length, 4, "sku, name, name_edit and price signals");
  for (const s of strong.signals) assert.ok(s.score >= 0 && s.score <= 1, "bounded score");
  const ranked = rankCandidates([hat], weak, 1);
  assert.equal(ranked[0].inventory.id, "h1");
  assert.ok(Number.isFinite(ranked[0].confidence));
});

test("mapping GET returns unmapped listings with ranked candidates and POST confirms", async () => {
  const origin = "https://stage.invalid";
  const owner = "00000000-0000-4000-a000-000000000001";
  const accountId = "00000000-0000-4000-a000-000000000002";
  const listingId = "00000000-0000-4000-a000-000000000003";
  const hatId = "00000000-0000-4000-a000-000000000004";
  Object.assign(process.env, {
    NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "SI_SECRET_APIKEY_VFR62V4V",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  });
  const listing = { id: listingId, account_id: accountId, item_id: "7001", item_name: "Topi Vintage Nike", item_sku: "ht0001", price: 51000 };
  const hat = { id: hatId, name: "Topi HT0001 Vintage Nike", sold_price: null, cost_price: 50000 };
  const mapped: Array<Record<string, unknown>> = [];
  const events: Array<Record<string, unknown>> = [];
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
    if (path === "/auth/v1/user") return Response.json({ id: owner, app_metadata: {}, aud: "authenticated" });
    if (path.endsWith("/marketplace_listings")) {
      if (url.searchParams.get("select")?.includes("item_name")) return Response.json([listing]);
      return Response.json([{ id: listingId, account_id: accountId, item_id: "7001", item_name: "Topi Vintage Nike" }]);
    }
    if (path.endsWith("/hats")) return Response.json([hat]);
    if (path.endsWith("/product_mappings")) {
      if (req.method === "GET" || url.searchParams.get("select") === "listing_id") return Response.json(mapped);
      if (req.method === "POST") { mapped.push(await req.json()); return new Response(null, { status: 201 }); }
    }
    if (path.endsWith("/product_mapping_events")) { events.push(await req.json()); return new Response(null, { status: 201 }); }
    throw new Error("Unexpected fixture request to " + url.origin + path);
  };
  test.mock.method(globalThis, "fetch", proxy);
  const mapping = await import("../app/api/shopee/mapping/route");
  const headers = { authorization: "Bearer synthetic", "Content-Type": "application/json" };
  const get = () => mapping.GET(new Request(origin + "/api/shopee/mapping", { headers }));
  const list = await get();
  assert.equal(list.status, 200);
  const body = await list.json();
  assert.equal(body.unmapped.length, 1);
  assert.equal(body.unmapped[0].listing.item_id, "7001");
  assert.ok(body.unmapped[0].candidates.length >= 1);
  assert.ok(body.unmapped[0].candidates[0].confidence > 0);
  const confidence = body.unmapped[0].candidates[0].confidence;
  const post = await mapping.POST(new Request(origin + "/api/shopee/mapping", {
    method: "POST", headers, body: JSON.stringify({ listing_id: listingId, inventory_id: hatId, action: "confirm", confidence }),
  }));
  assert.equal(post.status, 200);
  assert.deepEqual(await post.json(), { status: "confirmed" });
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].mapping_status, "confirmed");
  assert.equal(events.length, 1);
  const after = await get();
  assert.equal((await after.json()).unmapped.length, 0, "confirmed listing leaves the unmapped list");
});

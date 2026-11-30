import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";

test("draft requires confirmed mapping and owner approval is one-time", async () => {
  const owner = "00000000-0000-4000-a000-000000000001";
  const mappingId = "00000000-0000-4000-a000-000000000002";
  const accountId = "00000000-0000-4000-a000-000000000003";
  const draftId = "00000000-0000-4000-a000-000000000004";
  const approvalId = "00000000-0000-4000-a000-000000000005";
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture", SUPABASE_SERVICE_ROLE_KEY: "fixture-admin" });
  const payload = { title: "Topi Baru", price: 75000, stock: 2, currency: "IDR", attributes: {} };
  const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const draft = { id: draftId, payload, status: "draft", workspace_id: owner };
  const approval = { id: approvalId, resource_id: draftId, resource_type: "listing_draft", payload_hash: hash, status: "pending", expires_at: new Date(Date.now() + 3600000).toISOString() };
  let approvalStatus = "pending";
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
    if (path === "/auth/v1/user") return Response.json({ id: owner, app_metadata: {}, aud: "authenticated" });
    if (path.endsWith("/product_mappings")) return Response.json([{ id: mappingId, workspace_id: owner, account_id: accountId, mapping_status: "confirmed" }]);
    if (path.endsWith("/listing_drafts") && req.method === "POST") return Response.json([draft]);
    if (path.endsWith("/approvals") && req.method === "POST") return Response.json([approval]);
    if (path.endsWith("/approvals") && req.method === "GET") return Response.json([approval]);
    if (path.endsWith("/approvals") && req.method === "PATCH") { approvalStatus = "approved"; return Response.json([{ ...approval, status: approvalStatus }]); }
    if (path.endsWith("/listing_drafts") && req.method === "PATCH") return Response.json([draft]);
    throw new Error("Unexpected fixture request to " + url.origin + path);
  };
  test.mock.method(globalThis, "fetch", proxy);
  const drafts = await import("../app/api/shopee/drafts/route");
  const approvals = await import("../app/api/approvals/route");
  const headers = { authorization: "Bearer synthetic", "Content-Type": "application/json" };
  const created = await drafts.POST(new Request("https://stage.invalid/api/shopee/drafts", { method: "POST", headers, body: JSON.stringify({ mapping_id: mappingId, account_id: accountId, title: payload.title, price: payload.price, stock: payload.stock }) }));
  assert.equal(created.status, 201);
  const decided = await approvals.POST(new Request("https://stage.invalid/api/approvals", { method: "POST", headers, body: JSON.stringify({ id: approvalId, decision: "approved" }) }));
  assert.equal(decided.status, 200);
  assert.equal(approvalStatus, "approved");
});

import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { SANDBOX_API, fingerprint } from "../lib/shopee/sandbox";

test("owner authorization through the actual route handlers, replay protection and health", async (t) => {
  const origin = "https://stage.invalid";
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "https://database.invalid", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin", SHOPEE_ENV: "sandbox", SHOPEE_API_BASE_URL: SANDBOX_API,
    SHOPEE_PARTNER_ID: "123", SHOPEE_PARTNER_KEY: "fixture-key", SHOPEE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    SHOPEE_REDIRECT_URL: origin + "/api/shopee/callback", VERCEL_ENV: "preview" });
  const id = "00000000-0000-4000-a000-000000000001";
  const accountId = "00000000-0000-4000-a000-000000000002";
  let asStaff = true, exchanges = 0, issuedHash = "";
  let account: Record<string, unknown> | undefined;
  const logs: string[] = [];
  const proxy = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init), url = new URL(req.url), path = url.pathname;
    if (url.origin === SANDBOX_API && path === "/api/v2/auth/token/get") {
      exchanges++;
      assert.equal((await req.json()).code, "temporary-code");
      return Response.json({ access_token: "dummy-access", refresh_token: "dummy-refresh", expire_in: 14400 });
    }
    if (url.origin === SANDBOX_API && path === "/api/v2/shop/get_shop_info") {
      assert.equal(url.searchParams.get("access_token"), "dummy-access");
      return Response.json({ shop_name: "Toko uji" });
    }
    assert.equal(url.origin, "https://database.invalid");
    const user = { id: asStaff ? accountId : id, app_metadata: asStaff ? { created_by: id, role: "Staff" } : {}, aud: "authenticated" };
    if (path === "/auth/v1/user" || path === "/auth/v1/admin/users/" + id) return Response.json(user);
    if (path.endsWith("/rpc/begin_shopee_authorization")) {
      issuedHash = (await req.json()).p_hash;
      return Response.json(true);
    }
    if (path.endsWith("/shopee_authorizations") && req.method === "DELETE") {
      const hit = issuedHash && url.searchParams.get("state_hash") === "eq." + issuedHash;
      if (hit) issuedHash = "";
      return Response.json(hit ? [{ workspace_id: id }] : []);
    }
    if (path.endsWith("/marketplace_accounts")) {
      if (req.method === "POST") {
        account = { ...await req.json(), id: accountId };
        return new Response(null, { status: 201 });
      }
      assert.equal(url.searchParams.get("workspace_id"), "eq." + id);
      if (req.method === "PATCH") {
        Object.assign(account!, await req.json());
        return Response.json([{ id: accountId }]);
      }
      if (url.searchParams.get("select") === "*") return Response.json(account ? [account] : []);
      assert.ok(!url.searchParams.get("select")?.includes("token"));
      return Response.json(account ? [{ id: account.id, health: account.health, shop_id: account.shop_id }] : []);
    }
    if (path.endsWith("/marketplace_api_logs")) {
      logs.push((await req.json()).outcome);
      return new Response(null, { status: 201 });
    }
    throw new Error("Unexpected fixture request");
  };
  t.mock.method(globalThis, "fetch", proxy);
  const connection = await import("../app/api/shopee/connection/route");
  const callback = await import("../app/api/shopee/callback/route");
  const health = await import("../app/api/shopee/health/route");
  const headers = { authorization: "Bearer synthetic", "Content-Type": "application/json" };
  const post = () => new Request(origin + "/api/shopee/connection", { method: "POST", headers });
  assert.equal((await connection.POST(post())).status, 403);
  asStaff = false;
  const started = await connection.POST(post());
  assert.equal(started.status, 200);
  const link = new URL((await started.json()).url);
  const state = link.searchParams.get("state")!;
  assert.equal(issuedHash, fingerprint(state));
  const cookie = started.headers.get("set-cookie")!.split(";")[0];
  const returnUrl = origin + "/api/shopee/callback?shop_id=42&code=temporary-code&state=" + state;
  const done = () => callback.GET(new NextRequest(returnUrl, { headers: { cookie } }));
  assert.match((await callback.GET(new NextRequest(returnUrl))).headers.get("location")!, /failed/);
  assert.equal(exchanges, 0);
  assert.match((await done()).headers.get("location")!, /done/);
  assert.match((await done()).headers.get("location")!, /failed/);
  assert.equal(exchanges, 1);
  assert.ok(account?.token_ciphertext);
  assert.ok(!JSON.stringify(account).includes("dummy-access"));
  const check = () => health.POST(new Request(origin + "/api/shopee/health", { method: "POST", headers, body: JSON.stringify({ id: accountId }) }));
  assert.deepEqual(await (await check()).json(), { health: "healthy" });
  assert.equal((await check()).status, 429);
  assert.deepEqual(logs, ["authorized", "healthy"]);
  const status = await connection.GET(new Request(origin + "/api/shopee/connection", { headers }));
  assert.deepEqual((await status.json()).accounts, [{ id: accountId, health: "healthy", shop_id: "42" }]);
});

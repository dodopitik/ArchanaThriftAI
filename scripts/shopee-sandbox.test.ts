import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { authorizeUrl, nonce, readTokens, sameNonce, sandboxClient, sandboxConfig, SANDBOX_API, sealTokens, signRequest } from "../lib/shopee/sandbox";

const env = { SHOPEE_ENV: "sandbox", SHOPEE_API_BASE_URL: SANDBOX_API, SHOPEE_PARTNER_ID: "123", SHOPEE_PARTNER_KEY: "fixture-key",
  SHOPEE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"), SHOPEE_REDIRECT_URL: "https://stage.invalid/api/shopee/callback" };
const config = sandboxConfig(env)!;

test("sandbox boundaries and authorization link with a browser-bound state", () => {
  for (const patch of [{ SHOPEE_ENV: "production" }, { VERCEL_ENV: "production" }, { SHOPEE_API_BASE_URL: "https://example.org" },
    { SHOPEE_REDIRECT_URL: "https://archana-stock.vercel.app/api/shopee/callback" }, { SHOPEE_TOKEN_ENCRYPTION_KEY: "short" }]) {
    assert.equal(sandboxConfig({ ...env, ...patch }), null);
  }
  const state = nonce();
  const url = new URL(authorizeUrl(config, state));
  assert.equal(url.origin, "https://open.sandbox.test-stable.shopee.com");
  assert.equal(url.searchParams.get("redirect_uri"), env.SHOPEE_REDIRECT_URL);
  assert.ok(sameNonce(url.searchParams.get("state")!, state));
  assert.equal(sameNonce(state, nonce()), false);
  assert.equal(sameNonce("", ""), false);
});

test("HMAC public and shop requests match fixed vectors", () => {
  assert.equal(signRequest(config, "/api/v2/auth/token/get", 1600000000), "1f1334a0662bfc1859ceeaf61a067f00c22448cdb76ee18db0a75448649e4a75");
  assert.equal(signRequest(config, "/api/v2/shop/get_shop_info", 1600000000, "access", "42"), "e5da8a4d94550af3d6e016bbe3a8d6e80bd448ef84aaa8eff1f854d241ce3797");
});

test("exchange, refresh, encryption scoped to workspace and shop, and permission failure", async () => {
  const paths: string[] = [];
  const api = sandboxClient(config, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, SANDBOX_API);
    assert.equal(init?.redirect, "error");
    paths.push(url.pathname);
    if (!init?.body) return Response.json({ error: "error_api_permission" });
    const body = JSON.parse(String(init.body));
    assert.equal(body.shop_id, 42);
    assert.equal(body.partner_id, 123);
    if (body.refresh_token) assert.equal(body.refresh_token, "r1");
    else assert.equal(body.code, "fixture-code");
    return Response.json({ access_token: "a1", refresh_token: body.refresh_token ? "r2" : "r1", expire_in: 14400, error: "" });
  });
  const first = await api.exchange("42", "fixture-code");
  const next = await api.refresh("42", first.refresh);
  assert.equal(next.refresh, "r2");
  const encrypted = sealTokens(config, "owner", "42", next);
  assert.deepEqual(readTokens(config, "owner", "42", encrypted), next);
  assert.throws(() => readTokens(config, "other-owner", "42", encrypted));
  assert.throws(() => readTokens(config, "owner", "43", encrypted));
  await assert.rejects(api.shop("42", next.access), /permission/);
  assert.deepEqual(paths, ["/api/v2/auth/token/get", "/api/v2/auth/access_token/get", "/api/v2/shop/get_shop_info"]);
});

test("bounded retries for reads, one attempt for a rotating credential", async () => {
  let calls = 0;
  const api = sandboxClient(config, async () => {
    calls++;
    return calls <= 2 ? new Response(null, { status: 503 }) : Response.json({ shop_name: "Fixture" });
  });
  assert.equal(await api.shop("42", "dummy"), "Fixture");
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(api.refresh("42", "dummy"), /unavailable/);
  assert.equal(calls, 1);
});

test("SQL enforces a one-time claim, throttles issuance and denies browser roles", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      insert into auth.users values ('00000000-0000-4000-a000-000000000001');`);
    await db.exec(await readFile("supabase/migrations/202612010001_shopee_sandbox.sql", "utf8"));
    await db.exec("set role service_role");
    const issue = () => db.query("select public.begin_shopee_authorization('00000000-0000-4000-a000-000000000001','fixture') as ok");
    assert.deepEqual((await issue()).rows, [{ ok: true }]);
    assert.deepEqual((await issue()).rows, [{ ok: false }]);
    const claim = () => db.query("delete from public.shopee_authorizations where state_hash = 'fixture' and expires_at > now() returning workspace_id");
    assert.equal((await claim()).rows.length, 1);
    assert.equal((await claim()).rows.length, 0);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(issue(), /permission denied/);
    await assert.rejects(db.query("select token_ciphertext from public.marketplace_accounts"), /permission denied/);
  } finally { await db.close(); }
});

import assert from "node:assert/strict";
import test from "node:test";
import { assertSafeBaseUrl, resolveRuntime } from "../lib/ai/provider";
import { runReadTool } from "../lib/ai/tools";
import { runArkaTurn } from "../lib/ai/run";
import { access, agent, CONVO, fakeDb, OWNER, READY } from "./ai-fixture";

test("assertSafeBaseUrl blocks internal, private, credentialed, and non-https URLs", () => {
  const bad = ["http://api.example.com/v1", "https://localhost/v1", "https://127.0.0.1/v1", "https://10.0.0.5/v1", "https://192.168.1.2/v1", "https://169.254.169.254/latest", "https://172.16.0.1/v1", "https://user:pw@api.example.com/v1", "not a url", "https://metadata.internal/v1"];
  for (const url of bad) assert.throws(() => assertSafeBaseUrl(url), Error, url);
  assert.equal(assertSafeBaseUrl("https://api.openai.com/v1").hostname, "api.openai.com");
});

test("resolveRuntime reports not_configured without keys and never invents readiness", () => {
  const saved = { ...process.env };
  const keys = ["HERMES_ENABLED", "HERMES_API_URL", "HERMES_API_KEY", "AI_PROVIDER_API_KEY", "OPENAI_API_KEY"];
  try {
    for (const k of keys) delete process.env[k];
    assert.equal(resolveRuntime().state, "not_configured");
    process.env.HERMES_ENABLED = "true";
    assert.equal(resolveRuntime().state, "not_configured"); // enabled but no URL/key
    process.env.HERMES_API_URL = "https://10.0.0.1:8642/v1"; // internal host blocked
    process.env.HERMES_API_KEY = "k";
    assert.equal(resolveRuntime().state, "not_configured");
    process.env.HERMES_API_URL = "https://hermes.example.com/v1";
    assert.equal(resolveRuntime().state, "ready");
  } finally {
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

test("runReadTool computes business numbers deterministically from DB rows", async () => {
  const { client } = fakeDb({
    hats: [
      { id: "1", user_id: OWNER, code: "AC-1", name: "A", status: "SOLD", cost_price: 100, sold_price: 250, stock_quantity: 0, bought_at: "2026-01-01", created_at: "2026-01-01" },
      { id: "2", user_id: OWNER, code: "AC-2", name: "B", status: "AVAILABLE", cost_price: 80, stock_quantity: 2, bought_at: "2025-01-01", created_at: "2025-01-01" },
    ],
    expenses: [{ id: "e1", user_id: OWNER, amount: 30, expense_date: "2026-01-02" }],
  });
  const profit = await runReadTool(access(client), "get_profit_report");
  assert.equal(profit.ok, true);
  assert.deepEqual(profit.data, { revenue: 250, cogs: 100, grossProfit: 150, totalExpenses: 30, netProfit: 120, currency: "IDR" });
  const write = await runReadTool(access(client), "record_offline_sale", {});
  assert.equal(write.ok, false); // write tools do not exist in the read-only registry
});

test("get_product_detail never leaks user_id or image paths", async () => {
  const { client } = fakeDb({ hats: [{ id: "p1", user_id: OWNER, image_url: "secret/path.png", code: "AC-9", name: "Z", status: "AVAILABLE" }] });
  const res = await runReadTool(access(client), "get_product_detail", { id: "p1" });
  const product = (res.data as { product: Record<string, unknown> }).product;
  assert.equal("user_id" in product, false);
  assert.equal("image_url" in product, false);
  assert.equal(product.code, "AC-9");
});

test("provider failure marks the task failed and stores NO assistant reply", async () => {
  const { tables, client } = fakeDb();
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response("boom", { status: 500 })) as typeof fetch;
  try {
    const res = await runArkaTurn(access(client), agent([]), CONVO, "halo", READY);
    assert.equal(res.ok, false);
    assert.equal(tables.ai_tasks[0].status, "failed");
    assert.equal(tables.ai_messages.filter((m) => m.role === "assistant").length, 0);
    assert.equal(tables.ai_usage_logs[0].status, "error");
  } finally { globalThis.fetch = original; }
});

test("a tool outside the agent's allow-list is rejected server-side", async () => {
  const { tables, client } = fakeDb();
  let call = 0;
  const original = globalThis.fetch;
  globalThis.fetch = (async () => {
    call += 1;
    const message = call === 1
      ? { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "get_profit_report", arguments: "{}" } }] }
      : { role: "assistant", content: "Tidak bisa mengakses data itu." };
    return Response.json({ choices: [{ message }], usage: { prompt_tokens: 5, completion_tokens: 3 }, model: "m" });
  }) as typeof fetch;
  try {
    const res = await runArkaTurn(access(client), agent(["get_stock_aging"]), CONVO, "profit?", READY);
    assert.equal(res.ok, true);
    assert.equal(tables.ai_tool_executions[0].status, "error"); // blocked by the permission check, never executed
    assert.equal((tables.ai_tool_executions[0].output as { error: string }).error, "Tool tidak diizinkan untuk agent ini.");
    assert.equal(tables.ai_tasks[0].status, "completed");
  } finally { globalThis.fetch = original; }
});

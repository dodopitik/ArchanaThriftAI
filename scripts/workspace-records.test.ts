import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { readWorkspaceRecords } from "../lib/workspace-records";

for (const table of ["hats", "expenses"] as const) {
  test(table + " loads every page within the workspace and keeps report ordering", async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({
      id: String(i + 1).padStart(5, "0"), name: "Nama sama", status: i % 2 ? "SOLD" : "AVAILABLE",
      created_at: i % 3 ? "2026-02-02T00:00:00Z" : "2026-03-02T00:00:00Z",
      expense_date: i % 3 ? "2026-02-02" : "2026-03-02",
    }));
    let requested = 0;
    const client = createClient("https://fixture.invalid", "fixture", { global: { fetch: async (input) => {
      const url = new URL(String(input));
      assert.equal(url.pathname, "/rest/v1/" + table);
      assert.equal(url.searchParams.get("user_id"), "eq.owner");
      assert.equal(url.searchParams.get("order"), "id.asc");
      const cursor = url.searchParams.get("id")?.slice(3) || "";
      requested++;
      return Response.json(rows.filter(r => r.id > cursor).slice(0, 113));
    } } });
    const result = await readWorkspaceRecords(client, "owner", table);
    assert.equal(result.error, null);
    assert.equal(result.data?.length, 1200);
    assert.equal(new Set(result.data?.map(row => row.id)).size, 1200);
    assert.equal(result.data?.[0].id, "00001");
    assert.equal(result.data?.[1].id, "00004");
    assert.equal(requested, 12);
  });
}

test("failure on a later page never publishes a partial report", async () => {
  let calls = 0;
  const client = createClient("https://fixture.invalid", "fixture", { global: { fetch: async () => {
    calls++;
    return calls === 1 ? Response.json([{ id: "a" }]) : Response.json({ message: "read failure" }, { status: 403 });
  } } });
  const result = await readWorkspaceRecords(client, "owner", "hats");
  assert.equal(result.data, null);
  assert.ok(result.error);
});

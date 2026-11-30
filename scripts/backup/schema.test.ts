import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { assertStagingEnvironment } from "../../lib/staging-environment";

test("development isolates external projects", () => {
  assert.doesNotThrow(() => assertStagingEnvironment({}));
  assert.doesNotThrow(() => assertStagingEnvironment({ NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }));
  const staging = { ARCHANA_STAGING_SUPABASE_ORIGIN: "https://stage.invalid", NEXT_PUBLIC_SUPABASE_URL: "https://stage.invalid" };
  assert.doesNotThrow(() => assertStagingEnvironment(staging));
  for (const url of ["https://live.invalid", "http://stage.invalid", "https://stage.invalid@live.invalid", "https://stage.invalid/path", "https://stage.invalid/?key=x"]) {
    assert.throws(() => assertStagingEnvironment({ ...staging, NEXT_PUBLIC_SUPABASE_URL: url }));
  }
  assert.throws(() => assertStagingEnvironment({ SUPABASE_SERVICE_ROLE_KEY: "synthetic" }));
});

test("empty staging bootstrap, legacy sales, expense categories and protection on rerun", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    const schema = await readFile("supabase/schema.sql", "utf8");
    await db.exec(`
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql as 'select null::uuid';
      create function auth.jwt() returns jsonb language sql as 'select null::jsonb';
    `);
    await db.exec(schema);
    const owner = "00000000-0000-4000-a000-000000000001";
    await db.query("insert into auth.users values ($1)", [owner]);
    await db.query(`insert into public.hats (user_id, code, name, status, cost_price, stock_quantity, sold_price)
      values ($1,'A','Multi','AVAILABLE',35,3,null),($1,'A','Legacy','SOLD',35,0,75),($1,'B','Loss','SOLD',40,0,20)`, [owner]);
    await db.query("insert into public.expenses (user_id,label,amount,type) values ($1,'Ongkir',5,'operational'),($1,'Modal',15,'owner_capital')", [owner]);
    await db.query("alter table public.hats add column brand text default 'legacy'");
    const before = await db.query("select * from public.hats order by id");
    await assert.rejects(db.exec(schema), /already exists/);
    await db.exec("rollback");
    assert.deepEqual(await db.query("select * from public.hats order by id"), before);
    const results = await db.exec(await readFile("supabase/checks/business-totals.sql", "utf8"));
    const business = results.find(result => result.fields?.some(field => field.name === "gross_profit"));
    assert.deepEqual(business?.rows[0], { user_id: owner, hat_rows: 3, sale_rows: 2, available_units: 3,
      inventory_cost: "105", revenue: 95, cost_of_sales: 75, gross_profit: "20", unlinked_sales: 2 });
    const expenses = results.find(result => result.fields?.some(field => field.name === "amount"));
    assert.deepEqual(expenses?.rows.map(row => row.amount), [5, 15]);
  } finally {
    await db.close();
  }
});

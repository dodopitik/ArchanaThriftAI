/**
 * Read-only check that the staging database has all tables the app relies on.
 * Connects with the service role and probes each expected table; reports which are
 * missing so migrations can be applied in the Supabase SQL Editor. Never writes data.
 *
 * Usage: npx tsx scripts/verify-db.ts
 * Exit code 0 = all tables present; 1 = at least one table is missing or not configured.
 */
import { createClient } from "@supabase/supabase-js";

const EXPECTED = [
  "hats",
  "product_mappings",
  "listing_drafts",
  "approvals",
  "sync_jobs",
  "ai_agents",
  "ai_conversations",
  "ai_messages",
  "ai_tasks",
  "ai_tool_executions",
  "ai_usage_logs",
  "stock_movements",
  "stock_reservations",
  "marketplace_accounts",
  "marketplace_listings",
  "marketplace_orders",
];

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.log("BELUM DIKONFIGURASI: set NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const missing: string[] = [];
  for (const table of EXPECTED) {
    const { error } = await db.from(table).select("id").limit(1);
    if (error) missing.push(table);
  }
  if (missing.length) {
    console.log("TABEL HILANG (" + missing.length + "/" + EXPECTED.length + "): " + missing.join(", "));
    console.log("Terapkan schema.sql + migrations 0001-0007 di Supabase SQL Editor, lalu jalankan ulang skrip ini.");
    process.exit(1);
  }
  console.log("OK: semua " + EXPECTED.length + " tabel inti ada di database staging.");
  process.exit(0);
}

main().catch((e) => {
  console.log("GAGAL konek: " + (e instanceof Error ? e.message : String(e)));
  process.exit(1);
});

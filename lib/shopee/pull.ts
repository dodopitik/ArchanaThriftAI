import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readTokens, sandboxClient, sandboxConfig, sealTokens, ShopeeFailure } from "@/lib/shopee/sandbox";

/**
 * Pull recent orders for a connected sandbox account and ingest them atomically.
 * Shared by the HTTP route and the background sync worker so both behave identically.
 * Idempotent: re-running re-upserts the same order_sn rather than duplicating rows.
 */
export async function pullOrdersForAccount(db: SupabaseClient, owner: string, accountId: string) {
  const config = sandboxConfig();
  if (!config) return { ok: false as const, outcome: "unavailable", imported: 0 };
  const { data: account, error } = await db.from("marketplace_accounts").select("*")
    .eq("workspace_id", owner).eq("id", accountId).eq("platform", "shopee").eq("environment", "sandbox").maybeSingle();
  if (error) return { ok: false as const, outcome: "unavailable", imported: 0 };
  if (!account) return { ok: false as const, outcome: "not_found", imported: 0 };

  const time = new Date().toISOString();
  let revision = String(account.revision);
  let outcome = "imported";
  let imported = 0;
  try {
    const shop = String(account.shop_id);
    let pair = readTokens(config, owner, shop, account.token_ciphertext);
    if (Date.parse(pair.expiresAt) <= Date.now() + 60_000) {
      if (account.refresh_started_at) throw new ShopeeFailure("authorization");
      const lock = await db.from("marketplace_accounts").update({ refresh_started_at: time })
        .eq("id", account.id).eq("workspace_id", owner).eq("revision", revision).is("refresh_started_at", null).select("id").maybeSingle();
      if (!lock.data || lock.error) throw new ShopeeFailure("unavailable");
      pair = await sandboxClient(config).refresh(shop, pair.refresh);
      const nextRevision = randomUUID();
      const saved = await db.from("marketplace_accounts").update({ token_ciphertext: sealTokens(config, owner, shop, pair),
        expires_at: pair.expiresAt, refresh_started_at: null, revision: nextRevision })
        .eq("workspace_id", owner).eq("id", account.id).eq("revision", revision).select("id").maybeSingle();
      if (!saved.data || saved.error) throw new ShopeeFailure("unavailable");
      revision = nextRevision;
    }
    const api = sandboxClient(config);
    const now = Math.floor(Date.now() / 1000);
    const summaries = await api.orders(shop, pair.access, now - 14 * 24 * 3600, now);
    for (const summary of summaries) {
      const detail = await api.orderDetail(shop, pair.access, summary.order_sn);
      const { error: ingestError } = await db.rpc("ingest_marketplace_order", {
        p_workspace: owner, p_account: account.id, p_order_sn: detail.order_sn,
        p_status: detail.order_status, p_total: detail.total_amount, p_currency: detail.currency,
        p_buyer: detail.buyer_username, p_pay_time: detail.pay_time,
        p_items: detail.items,
      });
      if (ingestError) throw new ShopeeFailure("unavailable");
      imported++;
    }
  } catch (e) {
    outcome = e instanceof ShopeeFailure ? e.category : "unavailable";
  }
  await db.from("marketplace_api_logs").insert({ workspace_id: owner, action: "order_import", outcome });
  return { ok: outcome === "imported", outcome, imported };
}

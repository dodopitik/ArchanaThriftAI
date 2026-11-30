import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { readTokens, sandboxClient, sandboxConfig, sealTokens, ShopeeFailure } from "@/lib/shopee/sandbox";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** List imported marketplace orders with their items for the workspace. */
export async function GET(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  const { data: orders, error } = await session.adminClient
    .from("marketplace_orders").select("id,order_sn,order_status,total_amount,currency,buyer_username,pay_time,synced_at")
    .eq("workspace_id", session.workspaceUserId).order("synced_at", { ascending: false }).limit(100);
  if (error) return json({ error: "Penyimpanan order staging belum siap." }, 503);
  const ids = (orders || []).map((o) => o.id);
  let items: Array<Record<string, unknown>> = [];
  if (ids.length) {
    const { data, error: itemError } = await session.adminClient.from("marketplace_order_items")
      .select("order_id,item_id,model_id,item_name,model_sku,quantity,price").in("order_id", ids);
    if (itemError) return json({ error: "Penyimpanan item order belum siap." }, 503);
    items = data || [];
  }
  const result = (orders || []).map((o) => ({ ...o, items: items.filter((i) => i.order_id === o.id) }));
  return json({ orders: result });
}

/**
 * Pull recent orders from a connected sandbox account. Idempotent: re-running
 * re-upserts the same order_sn rather than duplicating rows.
 */
export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (requester.id !== owner) return json({ error: "Impor order dikelola pemilik workspace." }, 403);
  const config = sandboxConfig();
  if (!config) return json({ error: "Sandbox belum dikonfigurasi." }, 503);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !/^[\da-f-]{36}$/i.test(body.id)) return json({ error: "ID akun tidak valid." }, 400);
  const { data: account, error } = await db.from("marketplace_accounts").select("*")
    .eq("workspace_id", owner).eq("id", body.id).eq("platform", "shopee").eq("environment", "sandbox").maybeSingle();
  if (error) return json({ error: "Penyimpanan staging belum siap." }, 503);
  if (!account) return json({ error: "Akun tidak ditemukan." }, 404);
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
      // Atomic ingestion: parent + items commit together inside one DB transaction.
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
  if (outcome !== "imported") return json({ error: "Impor order belum berhasil: " + outcome }, 502);
  return json({ imported });
}

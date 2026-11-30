import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { readTokens, sandboxClient, sandboxConfig, sealTokens, ShopeeFailure } from "@/lib/shopee/sandbox";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** List imported marketplace products for the workspace. */
export async function GET(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  const { data, error } = await session.adminClient
    .from("marketplace_listings")
    .select("id,account_id,item_id,item_name,item_sku,item_status,price,currency,stock,synced_at")
    .eq("workspace_id", session.workspaceUserId)
    .order("item_id");
  if (error) return json({ error: "Penyimpanan listing staging belum siap." }, 503);
  return json({ listings: data });
}

/**
 * Import the item catalogue from a connected sandbox account. Replace the
 * stored snapshot for that account with the live listing data.
 */
export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (requester.id !== owner) return json({ error: "Impor produk dikelola pemilik workspace." }, 403);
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
    const items = await sandboxClient(config).items(shop, pair.access);
    const synced = new Date().toISOString();
    // Refresh in place: upsert keeps existing listing IDs (and their confirmed mappings)
    // stable. Only listings no longer present are removed; their mappings cascade by design.
    if (items.length) {
      const rows = items.map((item) => ({ workspace_id: owner, account_id: account.id, ...item, synced_at: synced }));
      const { error: saveError } = await db.from("marketplace_listings").upsert(rows, { onConflict: "account_id,item_id" });
      if (saveError) throw new ShopeeFailure("unavailable");
    }
    const live = items.map((i) => i.item_id);
    const stale = db.from("marketplace_listings").delete().eq("workspace_id", owner).eq("account_id", account.id);
    const query = live.length ? stale.not("item_id", "in", `(${live.join(",")})`) : stale;
    const { error: deleteError } = await query;
    if (deleteError) throw new ShopeeFailure("unavailable");
    imported = items.length;
  } catch (e) {
    outcome = e instanceof ShopeeFailure ? e.category : "unavailable";
  }
  await db.from("marketplace_api_logs").insert({ workspace_id: owner, action: "item_import", outcome });
  if (outcome !== "imported") return json({ error: "Impor produk belum berhasil: " + outcome }, 502);
  return json({ imported });
}

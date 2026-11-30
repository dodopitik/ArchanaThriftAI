import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { rankCandidates } from "@/lib/mapping";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const uuid = /^[\da-f-]{36}$/i;

/** Unmapped listings joined with similarity-ranked inventory candidates. */
export async function GET(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  const db = session.adminClient;
  const owner = session.workspaceUserId;
  const [listings, hats, mappings] = await Promise.all([
    db.from("marketplace_listings").select("id,account_id,item_id,item_name,item_sku,price").eq("workspace_id", owner),
    db.from("hats").select("id,name,sold_price,cost_price").eq("user_id", owner),
    db.from("product_mappings").select("listing_id").eq("workspace_id", owner).eq("mapping_status", "confirmed"),
  ]);
  if (listings.error || hats.error || mappings.error) return json({ error: "Penyimpanan mapping belum siap." }, 503);
  const confirmed = new Set((mappings.data || []).map((m) => m.listing_id));
  const inventory = (hats.data || []).map((h) => ({
    id: String(h.id), name: typeof h.name === "string" ? h.name : null,
    price: typeof h.cost_price === "number" ? h.cost_price : (typeof h.sold_price === "number" ? h.sold_price : null),
  }));
  const unmapped = (listings.data || []).filter((l) => !confirmed.has(l.id)).map((l) => {
    const listing = { id: String(l.id), item_id: String(l.item_id),
      item_name: typeof l.item_name === "string" ? l.item_name : null,
      item_sku: typeof l.item_sku === "string" ? l.item_sku : null,
      price: typeof l.price === "number" ? l.price : null };
    return { listing, candidates: rankCandidates(inventory, listing, 3) };
  });
  return json({ unmapped });
}

/** Confirm or reject a mapping. Confirmations are auditable and idempotent. */
export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (requester.id !== owner) return json({ error: "Pemetaan produk dikelola pemilik workspace." }, 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.listing_id !== "string" || !uuid.test(body.listing_id)
    || typeof body.inventory_id !== "string" || !uuid.test(body.inventory_id)
    || !["confirm", "reject"].includes(body.action)) {
    return json({ error: "Permintaan mapping tidak valid." }, 400);
  }
  const { data: listing, error: listError } = await db.from("marketplace_listings").select("id,account_id,item_id,item_name")
    .eq("workspace_id", owner).eq("id", body.listing_id).maybeSingle();
  if (listError) return json({ error: "Penyimpanan mapping belum siap." }, 503);
  if (!listing) return json({ error: "Listing tidak ditemukan." }, 404);
  const { data: hat, error: hatError } = await db.from("hats").select("id").eq("user_id", owner).eq("id", body.inventory_id).maybeSingle();
  if (hatError) return json({ error: "Penyimpanan inventory belum siap." }, 503);
  if (!hat) return json({ error: "Produk inventory tidak ditemukan." }, 404);

  const status = body.action === "confirm" ? "confirmed" : "rejected";
  const confidence = typeof body.confidence === "number" && body.confidence >= 0 && body.confidence <= 1 ? body.confidence : 0;
  const record = {
    workspace_id: owner, inventory_id: body.inventory_id, account_id: listing.account_id,
    listing_id: body.listing_id, item_id: String(listing.item_id),
    listing_name: typeof listing.item_name === "string" ? listing.item_name : null,
    mapping_status: status, mapping_confidence: confidence, confirmed_by: owner,
  };
  const { error: upsertError } = await db.from("product_mappings").upsert(record, { onConflict: "listing_id" });
  if (upsertError) {
    if (upsertError.code === "23505") return json({ error: "Produk atau listing sudah dipetakan. Muat ulang." }, 409);
    return json({ error: "Gagal menyimpan mapping." }, 503);
  }
  await db.from("product_mapping_events").insert({ workspace_id: owner, inventory_id: body.inventory_id,
    listing_id: body.listing_id, action: body.action, confidence });
  return json({ status });
}

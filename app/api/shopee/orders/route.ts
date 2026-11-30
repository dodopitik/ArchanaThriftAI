import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { pullOrdersForAccount } from "@/lib/shopee/pull";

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
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !/^[\da-f-]{36}$/i.test(body.id)) return json({ error: "ID akun tidak valid." }, 400);
  const result = await pullOrdersForAccount(db, owner, body.id);
  if (result.outcome === "not_found") return json({ error: "Akun tidak ditemukan." }, 404);
  if (!result.ok) return json({ error: "Impor order belum berhasil: " + result.outcome }, 502);
  return json({ imported: result.imported });
}

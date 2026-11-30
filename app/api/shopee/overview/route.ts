import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Real, database-derived marketplace overview metrics for the workspace. */
export async function GET(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  const db = session.adminClient;
  const owner = session.workspaceUserId;

  const [accounts, listings, logs] = await Promise.all([
    db.from("marketplace_accounts").select("id,health,checked_at").eq("workspace_id", owner),
    db.from("marketplace_listings").select("id,account_id,item_status,price,synced_at").eq("workspace_id", owner),
    db.from("marketplace_api_logs").select("id").eq("workspace_id", owner),
  ]);
  if (accounts.error || listings.error || logs.error) return json({ error: "Penyimpanan overview staging belum siap." }, 503);

  const accountRows = accounts.data || [];
  const listingRows = listings.data || [];
  const active = listingRows.filter((l) => l.item_status === "NORMAL");
  const inactive = listingRows.filter((l) => l.item_status !== "NORMAL");
  const times = listingRows.map((l) => l.synced_at).filter((v): v is string => Boolean(v));
  const lastSyncAt = times.length ? times.reduce((a, b) => (a > b ? a : b)) : null;
  const connected = accountRows.filter((a) => a.health === "healthy").length;

  return json({
    connectedStores: accountRows.length,
    healthyStores: connected,
    totalListings: listingRows.length,
    activeListings: active.length,
    inactiveListings: inactive.length,
    unmappedProducts: listingRows.length, // No mapping exists yet; every listing is unmapped.
    apiLogCount: (logs.data || []).length,
    lastSyncAt,
    revenue: null,
    fees: null,
  });
}

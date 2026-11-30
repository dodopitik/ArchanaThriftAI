import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { readWorkspaceRecords } from "@/lib/workspace-records";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Financial analytics. Read-only: it reads existing hats sales and expenses using the
 * project's own definitions and never mutates them. Marketplace orders contribute to
 * the new-channel comparison; revenue/fees stay null until settlement data is real.
 */
export async function GET(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);

  const [hats, expenses, orders] = await Promise.all([
    readWorkspaceRecords(db, owner, "hats"),
    readWorkspaceRecords(db, owner, "expenses"),
    db.from("marketplace_orders").select("order_status,total_amount,currency,synced_at")
      .eq("workspace_id", owner).order("synced_at", { ascending: false }).limit(500),
  ]);
  if (hats.error || expenses.error || orders.error) return json({ error: "Gagal memuat data analitik." }, 503);

  const hatRows = hats.data || [];
  const sold = hatRows.filter((h) => String(h.status) === "SOLD");
  const revenue = sold.reduce((n, h) => n + (Number(h.sold_price) || 0), 0);
  const costOfGoodsSold = sold.reduce((n, h) => n + (Number(h.cost_price) || 0), 0);
  const grossProfit = revenue - costOfGoodsSold;
  const available = hatRows.filter((h) => String(h.status) === "AVAILABLE");
  const inventoryValue = available.reduce((n, h) => n + (Number(h.cost_price) || 0), 0);

  const expenseRows = expenses.data || [];
  const totalExpenses = expenseRows.reduce((n, e) => n + (Number(e.amount) || 0), 0);
  const netProfit = grossProfit - totalExpenses;

  const orderRows = orders.data || [];
  const marketplaceRevenue = orderRows.reduce((n, o) => n + (Number(o.total_amount) || 0), 0);

  return json({
    sales: {
      unitsSold: sold.length,
      revenue, costOfGoodsSold, grossProfit,
      availableUnits: available.length, inventoryValue,
    },
    expenses: { total: totalExpenses, count: expenseRows.length },
    profit: { gross: grossProfit, net: netProfit },
    marketplace: {
      orders: orderRows.length,
      revenue: marketplaceRevenue,
      fees: null, // blocked until the settlement/orders module provides real fee data
      comparison: {
        legacyRevenue: revenue,
        marketplaceRevenue,
      },
    },
    currency: "IDR",
    generatedAt: new Date().toISOString(),
  });
}

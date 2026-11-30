import { readWorkspaceRecords } from "@/lib/workspace-records";
import type { AiAccess } from "@/lib/ai/arka";

export type Row = Record<string, unknown> & { id: string };
export type ToolResult = { ok: boolean; tool: string; data: unknown };

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const isSold = (row: Row) => String(row.status) === "SOLD";
const isAvailable = (row: Row) => String(row.status) === "AVAILABLE";
const units = (row: Row) => Math.max(0, num(row.stock_quantity));

/** Read-only tools Arka may call. Each reads live from the DB; nothing is invented or cached. */
export const READ_TOOLS: { name: string; description: string; parameters: Record<string, unknown> }[] = [
  { name: "get_business_overview", description: "Ringkasan bisnis: produk, stok, omzet, laba kotor/bersih, nilai stok.", parameters: { type: "object", properties: {} } },
  { name: "get_inventory_summary", description: "Ringkasan stok: produk/unit tersedia, terjual, nilai modal.", parameters: { type: "object", properties: {} } },
  { name: "get_sales_report", description: "Laporan penjualan: unit terjual, omzet, penjualan terbaru.", parameters: { type: "object", properties: {} } },
  { name: "get_profit_report", description: "Omzet, HPP, laba kotor, pengeluaran, laba bersih.", parameters: { type: "object", properties: {} } },
  { name: "get_cashflow_report", description: "Estimasi kas: penjualan dikurangi pengeluaran, modal tertahan di stok.", parameters: { type: "object", properties: {} } },
  { name: "get_expense_report", description: "Total pengeluaran dan pengeluaran terbesar.", parameters: { type: "object", properties: {} } },
  { name: "get_stock_aging", description: "Distribusi umur stok tersedia (0-30/31-60/61-90/>90 hari).", parameters: { type: "object", properties: {} } },
  { name: "get_slow_moving_products", description: "Produk tersedia yang paling lama belum laku.", parameters: { type: "object", properties: {} } },
  { name: "get_brand_performance", description: "Performa penjualan per merek/kode awalan.", parameters: { type: "object", properties: {} } },
  { name: "get_failed_sync_jobs", description: "Jumlah job sinkronisasi marketplace yang gagal.", parameters: { type: "object", properties: {} } },
  {
    name: "search_products",
    description: "Cari produk berdasarkan kode atau nama.",
    parameters: { type: "object", properties: { query: { type: "string", maxLength: 100 } }, required: ["query"] },
  },
  {
    name: "get_product_detail",
    description: "Detail satu produk berdasarkan id.",
    parameters: { type: "object", properties: { id: { type: "string", maxLength: 64 } }, required: ["id"] },
  },
];

const dayMs = 86400000;
function ageDays(boughtAt: unknown, today: number): number {
  const t = Date.parse(String(boughtAt || "").slice(0, 10) + "T00:00:00Z");
  return Number.isFinite(t) ? Math.max(0, Math.floor((today - t) / dayMs)) : 0;
}

function summarize(hats: Row[], expenses: Row[], today: number) {
  const sold = hats.filter(isSold);
  const available = hats.filter(isAvailable);
  const revenue = sold.reduce((s, h) => s + num(h.sold_price), 0);
  const cogs = sold.reduce((s, h) => s + num(h.cost_price), 0);
  const totalExpenses = expenses.reduce((s, e) => s + num(e.amount), 0);
  const grossProfit = revenue - cogs;
  return {
    totalProducts: hats.length,
    available: {
      products: available.length,
      units: available.reduce((s, h) => s + units(h), 0),
      inventoryValue: available.reduce((s, h) => s + num(h.cost_price) * units(h), 0),
    },
    sold: { products: sold.length, revenue, cogs },
    grossProfit,
    totalExpenses,
    netProfit: grossProfit - totalExpenses,
    currency: "IDR" as const,
    asOf: new Date(today).toISOString().slice(0, 10),
  };
}

function brandPerformance(hats: Row[]) {
  const byBrand = new Map<string, { brand: string; soldUnits: number; revenue: number; profit: number; availableUnits: number }>();
  for (const h of hats) {
    const brand = String(h.brand || String(h.code || "").split("-")[0] || "Tanpa merek");
    const b = byBrand.get(brand) || { brand, soldUnits: 0, revenue: 0, profit: 0, availableUnits: 0 };
    if (isSold(h)) {
      b.soldUnits += 1;
      b.revenue += num(h.sold_price);
      b.profit += num(h.sold_price) - num(h.cost_price);
    } else if (isAvailable(h)) b.availableUnits += units(h);
    byBrand.set(brand, b);
  }
  return [...byBrand.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 20);
}

const needsHats = (tool: string) => tool !== "get_failed_sync_jobs" && tool !== "get_expense_report";
const needsExpenses = (tool: string) =>
  ["get_business_overview", "get_profit_report", "get_cashflow_report", "get_expense_report"].includes(tool);

/** Execute one allowed read tool. Unknown or disallowed tools fail closed. */
export async function runReadTool(access: AiAccess, tool: string, input: Record<string, unknown> = {}): Promise<ToolResult> {
  if (!READ_TOOLS.some((t) => t.name === tool)) return { ok: false, tool, data: { error: "Tool tidak dikenal." } };
  const today = Date.now();
  let hats: Row[] = [];
  let expenses: Row[] = [];
  if (needsHats(tool)) {
    const res = await readWorkspaceRecords(access.db, access.workspaceId, "hats");
    if (res.error) return { ok: false, tool, data: { error: "Gagal membaca data stok." } };
    hats = (res.data || []) as Row[];
  }
  if (needsExpenses(tool)) {
    const res = await readWorkspaceRecords(access.db, access.workspaceId, "expenses");
    if (res.error) return { ok: false, tool, data: { error: "Gagal membaca data pengeluaran." } };
    expenses = (res.data || []) as Row[];
  }
  const s = () => summarize(hats, expenses, today);

  switch (tool) {
    case "get_business_overview":
      return { ok: true, tool, data: s() };
    case "get_inventory_summary": {
      const a = hats.filter(isAvailable);
      return { ok: true, tool, data: { totalProducts: hats.length, availableProducts: a.length, availableUnits: a.reduce((n, h) => n + units(h), 0), soldProducts: hats.filter(isSold).length, inventoryValue: a.reduce((n, h) => n + num(h.cost_price) * units(h), 0), currency: "IDR" } };
    }
    case "get_sales_report": {
      const sold = hats.filter(isSold);
      return { ok: true, tool, data: { unitsSold: sold.length, revenue: sold.reduce((n, h) => n + num(h.sold_price), 0), recent: sold.slice(0, 10).map((h) => ({ id: h.id, code: h.code, name: h.name, soldPrice: num(h.sold_price), soldAt: h.sold_at ?? null, platform: h.platform ?? "" })), currency: "IDR" } };
    }
    case "get_profit_report": {
      const r = s();
      return { ok: true, tool, data: { revenue: r.sold.revenue, cogs: r.sold.cogs, grossProfit: r.grossProfit, totalExpenses: r.totalExpenses, netProfit: r.netProfit, currency: "IDR" } };
    }
    case "get_cashflow_report": {
      const r = s();
      return { ok: true, tool, data: { cashInFromSales: r.sold.revenue, cashOutExpenses: r.totalExpenses, capitalTiedInStock: r.available.inventoryValue, estimatedNet: r.sold.revenue - r.totalExpenses, note: "Estimasi sederhana, bukan laporan akuntansi resmi.", currency: "IDR" } };
    }
    case "get_expense_report": {
      const top = [...expenses].sort((a, b) => num(b.amount) - num(a.amount)).slice(0, 10);
      return { ok: true, tool, data: { total: expenses.reduce((n, e) => n + num(e.amount), 0), count: expenses.length, top: top.map((e) => ({ id: e.id, description: e.description ?? e.note ?? "", amount: num(e.amount), date: e.expense_date ?? null })), currency: "IDR" } };
    }
    case "get_stock_aging": {
      const a = hats.filter(isAvailable);
      const aging = { days0to30: 0, days31to60: 0, days61to90: 0, over90: 0 };
      for (const h of a) {
        const d = ageDays(h.bought_at, today);
        if (d <= 30) aging.days0to30 += 1;
        else if (d <= 60) aging.days31to60 += 1;
        else if (d <= 90) aging.days61to90 += 1;
        else aging.over90 += 1;
      }
      return { ok: true, tool, data: { availableProducts: a.length, aging } };
    }
    case "get_slow_moving_products": {
      const products = hats.filter(isAvailable)
        .map((h) => ({ id: h.id, code: h.code, name: h.name, costPrice: num(h.cost_price), daysInStock: ageDays(h.bought_at, today) }))
        .sort((a, b) => b.daysInStock - a.daysInStock).slice(0, 15);
      return { ok: true, tool, data: { products } };
    }
    case "get_brand_performance":
      return { ok: true, tool, data: { brands: brandPerformance(hats), currency: "IDR" } };
    case "search_products": {
      const q = String(input.query || "").trim().toLowerCase().slice(0, 100);
      const hit = q ? hats.filter((h) => String(h.code || "").toLowerCase().includes(q) || String(h.name || "").toLowerCase().includes(q)) : [];
      return { ok: true, tool, data: { count: hit.length, products: hit.slice(0, 10).map((h) => ({ id: h.id, code: h.code, name: h.name, status: h.status, costPrice: num(h.cost_price), soldPrice: h.sold_price ?? null })) } };
    }
    case "get_product_detail": {
      const row = hats.find((h) => h.id === String(input.id));
      if (!row) return { ok: false, tool, data: { error: "Produk tidak ditemukan." } };
      // Expose business fields only, never user_id or image storage paths.
      const { user_id: _u, image_url: _i, ...safe } = row as Record<string, unknown>;
      void _u; void _i;
      return { ok: true, tool, data: { product: safe } };
    }
    case "get_failed_sync_jobs": {
      const count = (status: string) =>
        access.db.from("sync_jobs").select("id", { count: "exact", head: true }).eq("workspace_id", access.workspaceId).eq("status", status);
      const [retrying, dead] = await Promise.all([count("failed"), count("dead")]);
      if (retrying.error || dead.error) return { ok: false, tool, data: { error: "Data sinkronisasi belum tersedia." } };
      // "failed" jobs will be retried by the worker; "dead" jobs exhausted their attempts and need attention.
      return { ok: true, tool, data: { retrying: retrying.count ?? 0, dead: dead.count ?? 0 } };
    }
    default:
      return { ok: false, tool, data: { error: "Tool tidak dikenal." } };
  }
}

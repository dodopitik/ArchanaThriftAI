"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Account = { id: string; shop_id: string; shop_name: string | null; health: string; checked_at: string | null };
type Listing = { id: string; account_id: string; item_id: string; item_name: string | null; item_sku: string | null;
  item_status: string; price: number | null; currency: string | null; stock: number | null; synced_at: string };
type Overview = { connectedStores: number; healthyStores: number; totalListings: number; activeListings: number;
  inactiveListings: number; unmappedProducts: number; apiLogCount: number; lastSyncAt: string | null; revenue: null; fees: null };
type Candidate = { inventory: { id: string; name: string | null; price: number | null }; confidence: number;
  signals: Array<{ name: string; weight: number; score: number }> };
type Unmapped = { listing: { id: string; item_id: string; item_name: string | null; item_sku: string | null; price: number | null };
  candidates: Candidate[] };
type OrderItem = { item_id: string | null; item_name: string | null; model_sku: string | null; quantity: number; price: number | null };
type Order = { id: string; order_sn: string; order_status: string | null; total_amount: number | null;
  currency: string | null; buyer_username: string | null; pay_time: string | null; synced_at: string; items: OrderItem[] };
type Analytics = {
  sales: { unitsSold: number; revenue: number; costOfGoodsSold: number; grossProfit: number; availableUnits: number; inventoryValue: number };
  expenses: { total: number; count: number };
  profit: { gross: number; net: number };
  marketplace: { orders: number; revenue: number; fees: null; comparison: { legacyRevenue: number; marketplaceRevenue: number } };
};

const labels: Record<string, string> = { authorized: "Menunggu pemeriksaan", healthy: "Terhubung", permission: "Izin ditolak",
  limited: "Batas API tercapai", unavailable: "Layanan belum tersedia", authorization: "Perlu otorisasi ulang", invalid_response: "Respons API tidak valid" };
const button = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900";
const ghost = "rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200";

async function api(path: string, method = "GET", body?: object) {
  const session = await getSupabaseClient()?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token) throw new Error("Masuk sebagai owner untuk mengelola toko.");
  const result = await fetch("/api/shopee/" + path, { method, cache: "no-store", headers: {
    Authorization: "Bearer " + token, "Content-Type": "application/json",
  }, body: body && JSON.stringify(body) });
  const data = await result.json();
  if (!result.ok) throw new Error(data.error || "Gagal memuat koneksi.");
  return data;
}

function rupiah(value: number | null, currency: string | null) {
  if (value === null) return "—";
  try { return new Intl.NumberFormat("id-ID", { style: "currency", currency: currency || "IDR", maximumFractionDigits: 0 }).format(value); }
  catch { return String(value); }
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
    </div>
  );
}

export default function MarketplacePanel() {
  const [configured, setConfigured] = useState<boolean | null>(isSupabaseConfigured ? null : false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [unmapped, setUnmapped] = useState<Unmapped[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    await Promise.all([api("connection"), api("overview"), api("items"), api("mapping"), api("orders"), api("analytics")]).then(([conn, ov, it, mp, ord, an]) => {
      setMessage("");
      setConfigured(conn.configured);
      setAccounts(conn.accounts || []);
      setOverview(ov);
      setListings(it.listings || []);
      setUnmapped(mp.unmapped || []);
      setOrders(ord.orders || []);
      setAnalytics(an);
      if (new URLSearchParams(location.search).get("shopee_return") === "failed") setMessage("Otorisasi belum berhasil. Hubungkan kembali toko sandbox.");
    }, (e: unknown) => {
      setMessage(e instanceof Error ? e.message : "Gagal memuat data marketplace.");
    });
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(id?: string) {
    setPending(true);
    setMessage("");
    try {
      if (id) {
        await api("health", "POST", { id });
        await load();
      } else {
        const { url } = await api("connection", "POST");
        window.location.assign(url);
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : "Gagal memproses permintaan."); }
    finally { setPending(false); }
  }

  async function importProducts(id: string) {
    setPending(true);
    setMessage("");
    try {
      const result = await api("items", "POST", { id });
      setMessage(`Impor selesai: ${result.imported} produk tersimpan.`);
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Impor produk gagal."); }
    finally { setPending(false); }
  }

  async function importOrders(id: string) {
    setPending(true);
    setMessage("");
    try {
      const result = await api("orders", "POST", { id });
      setMessage(`Impor order selesai: ${result.imported} order tersimpan.`);
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Impor order gagal."); }
    finally { setPending(false); }
  }

  async function mapAction(listingId: string, inventoryId: string, action: "confirm" | "reject", confidence: number) {
    setPending(true);
    setMessage("");
    try {
      await api("mapping", "POST", { listing_id: listingId, inventory_id: inventoryId, action, confidence });
      setMessage(action === "confirm" ? "Pemetaan dikonfirmasi." : "Pemetaan ditolak.");
      await load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Gagal menyimpan pemetaan."); }
    finally { setPending(false); }
  }

  const firstAccountId = accounts[0]?.id;
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm dark:bg-slate-900">
      <h2 className="text-xl font-bold">Marketplace</h2>

      <h3 className="mt-5 font-semibold">Ringkasan</h3>
      {overview ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Metric label="Toko terhubung" value={overview.connectedStores} />
          <Metric label="Listing" value={overview.totalListings} />
          <Metric label="Listing aktif" value={overview.activeListings} />
          <Metric label="Listing nonaktif" value={overview.inactiveListings} />
          <Metric label="Belum dipetakan" value={overview.unmappedProducts} />
        </div>
      ) : configured && <p role="status" className="mt-2 text-sm">Memuat ringkasan…</p>}
      {overview?.lastSyncAt && (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          Sinkronisasi produk terakhir {new Date(overview.lastSyncAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB
        </p>
      )}

      <h3 className="mt-6 font-semibold">Toko Shopee Sandbox</h3>
      {configured === false && <p className="mt-2 text-sm">Belum dikonfigurasi. Koneksi toko memerlukan Supabase staging dan kredensial sandbox.</p>}
      {configured === null && !message && <p role="status" className="mt-2 text-sm">Memuat koneksi…</p>}
      {configured && <>
        <p className="my-3 text-sm">{accounts.length ? `${accounts.length} akun terotorisasi` : "Belum ada toko yang diotorisasi."}</p>
        {accounts.map(a => <div key={a.id} className="my-3 flex flex-wrap items-center justify-between gap-3 border-t py-3 dark:border-slate-700">
          <div><p className="font-semibold">{a.shop_name || "Toko " + a.shop_id}</p>
            <p className="text-sm">{labels[a.health] || a.health}</p>
            {a.checked_at && <p className="text-sm">Pemeriksaan terakhir {new Date(a.checked_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" className={ghost} disabled={pending} onClick={() => void importProducts(a.id)}>Impor produk</button>
            <button type="button" className={ghost} disabled={pending} onClick={() => void importOrders(a.id)}>Impor order</button>
            <button type="button" className={button} disabled={pending} onClick={() => void act(a.id)}>Periksa koneksi</button>
          </div>
        </div>)}
        <button type="button" className={button} disabled={pending} onClick={() => void act()}>Hubungkan toko sandbox</button>
      </>}

      {configured && listings.length > 0 && <>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Produk Shopee ({listings.length})</h3>
          {firstAccountId && <button type="button" className={ghost} disabled={pending} onClick={() => void importProducts(firstAccountId)}>Segarkan produk</button>}
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b dark:border-slate-700">
              <th className="py-2 pr-3">ID</th><th className="py-2 pr-3">Judul</th><th className="py-2 pr-3">SKU</th>
              <th className="py-2 pr-3">Harga</th><th className="py-2 pr-3">Stok</th><th className="py-2 pr-3">Status</th>
            </tr></thead>
            <tbody>
              {listings.map(l => <tr key={l.id} className="border-b last:border-0 dark:border-slate-700">
                <td className="py-2 pr-3 font-mono text-xs">{l.item_id}</td>
                <td className="py-2 pr-3">{l.item_name || "—"}</td>
                <td className="py-2 pr-3 font-mono text-xs">{l.item_sku || "—"}</td>
                <td className="py-2 pr-3">{rupiah(l.price, l.currency)}</td>
                <td className="py-2 pr-3">{l.stock ?? "—"}</td>
                <td className="py-2 pr-3">{l.item_status}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </>}

      {configured && unmapped.length > 0 && <>
        <h3 className="mt-6 font-semibold">Pemetaan Produk ({unmapped.length})</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Skor kemiripan dihitung dari data nyata; konfirmasi owner diperlukan sebelum sinkronisasi otomatis.</p>
        <div className="mt-3 space-y-4">
          {unmapped.map(({ listing, candidates }) => (
            <div key={listing.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{listing.item_name || "—"}</p>
                  <p className="font-mono text-xs text-slate-500">Item {listing.item_id}{listing.item_sku ? " · " + listing.item_sku : ""}</p>
                  <p className="text-sm">{rupiah(listing.price, null)}</p>
                </div>
              </div>
              {candidates.length ? (
                <div className="mt-3 space-y-2">
                  {candidates.map((c) => (
                    <div key={c.inventory.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
                      <div>
                        <p className="text-sm font-semibold">{c.inventory.name || "—"}</p>
                        <p className="text-xs text-slate-500">{rupiah(c.inventory.price, null)} · skor {Math.round(c.confidence * 100)}%</p>
                        <p className="text-xs text-slate-400">{c.signals.map((s) => `${s.name} ${Math.round(s.score * 100)}%`).join(" · ")}</p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" className={button} disabled={pending} onClick={() => void mapAction(listing.id, c.inventory.id, "confirm", c.confidence)}>Konfirmasi</button>
                        <button type="button" className={ghost} disabled={pending} onClick={() => void mapAction(listing.id, c.inventory.id, "reject", c.confidence)}>Tolak</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="mt-2 text-sm text-slate-500">Tidak ada kandidat inventory yang cocok.</p>}
            </div>
          ))}
        </div>
      </>}

      {configured && orders.length > 0 && <>
        <h3 className="mt-6 font-semibold">Order Shopee ({orders.length})</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b dark:border-slate-700">
              <th className="py-2 pr-3">Order SN</th><th className="py-2 pr-3">Pembeli</th><th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Item</th><th className="py-2 pr-3">Total</th><th className="py-2 pr-3">Sinkron</th>
            </tr></thead>
            <tbody>
              {orders.map(o => <tr key={o.id} className="border-b last:border-0 dark:border-slate-700">
                <td className="py-2 pr-3 font-mono text-xs">{o.order_sn}</td>
                <td className="py-2 pr-3">{o.buyer_username || "—"}</td>
                <td className="py-2 pr-3">{o.order_status || "—"}</td>
                <td className="py-2 pr-3">{o.items.reduce((n, i) => n + i.quantity, 0)}</td>
                <td className="py-2 pr-3">{rupiah(o.total_amount, o.currency)}</td>
                <td className="py-2 pr-3 text-xs text-slate-500">{new Date(o.synced_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </>}

      {analytics && <>
        <h3 className="mt-6 font-semibold">Analitik Keuangan</h3>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Perbandingan penjualan legacy dan marketplace berdasarkan data nyata; biaya Shopee tetap kosong sampai modul settlement aktif.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Metric label="Unit terjual" value={analytics.sales.unitsSold} />
          <Metric label="Pendapatan legacy" value={rupiah(analytics.sales.revenue, "IDR")} />
          <Metric label="HPP terjual" value={rupiah(analytics.sales.costOfGoodsSold, "IDR")} />
          <Metric label="Laba kotor" value={rupiah(analytics.sales.grossProfit, "IDR")} />
          <Metric label="Pengeluaran" value={rupiah(analytics.expenses.total, "IDR")} />
          <Metric label="Laba bersih" value={rupiah(analytics.profit.net, "IDR")} />
          <Metric label="Order marketplace" value={analytics.marketplace.orders} />
          <Metric label="Pendapatan marketplace" value={rupiah(analytics.marketplace.revenue, "IDR")} />
        </div>
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          Perbandingan: legacy {rupiah(analytics.marketplace.comparison.legacyRevenue, "IDR")} · marketplace {rupiah(analytics.marketplace.comparison.marketplaceRevenue, "IDR")}
        </p>
      </>}

      {message && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">{message}</p>}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Account = { id: string; shop_id: string; shop_name: string | null; health: string; checked_at: string | null };
const labels: Record<string, string> = { authorized: "Menunggu pemeriksaan", healthy: "Terhubung", permission: "Izin ditolak",
  limited: "Batas API tercapai", unavailable: "Layanan belum tersedia", authorization: "Perlu otorisasi ulang", invalid_response: "Respons API tidak valid" };
const button = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900";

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

export default function MarketplacePanel() {
  const [configured, setConfigured] = useState<boolean | null>(isSupabaseConfigured ? null : false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    await api("connection").then((result) => {
      setMessage("");
      setConfigured(result.configured);
      setAccounts(result.accounts || []);
      if (new URLSearchParams(location.search).get("shopee_return") === "failed") setMessage("Otorisasi belum berhasil. Hubungkan kembali toko sandbox.");
    }, (e: unknown) => {
      setMessage(e instanceof Error ? e.message : "Gagal memuat toko.");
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
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm dark:bg-slate-900">
      <h2 className="text-xl font-bold">Marketplace</h2>
      <h3 className="mt-5 font-semibold">Toko Shopee Sandbox</h3>
      {configured === false && <p className="mt-2 text-sm">Belum dikonfigurasi. Koneksi toko memerlukan Supabase staging dan kredensial sandbox.</p>}
      {configured === null && !message && <p role="status" className="mt-2 text-sm">Memuat koneksi…</p>}
      {configured && <>
        <p className="my-3 text-sm">{accounts.length ? `${accounts.length} akun terotorisasi` : "Belum ada toko yang diotorisasi."}</p>
        {accounts.map(a => <div key={a.id} className="my-3 flex flex-wrap items-center justify-between gap-3 border-t py-3">
          <div><p className="font-semibold">{a.shop_name || "Toko " + a.shop_id}</p>
            <p className="text-sm">{labels[a.health] || a.health}</p>
            {a.checked_at && <p className="text-sm">Pemeriksaan terakhir {new Date(a.checked_at).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB</p>}
          </div>
          <button type="button" className={button} disabled={pending} onClick={() => void act(a.id)}>Periksa koneksi</button>
        </div>)}
        <button type="button" className={button} disabled={pending} onClick={() => void act()}>Hubungkan toko sandbox</button>
      </>}
      {message && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">{message}</p>}
    </section>
  );
}

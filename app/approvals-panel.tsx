"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Approval = {
  id: string;
  resource_type: string;
  resource_id: string;
  payload_hash: string;
  status: "pending" | "approved" | "rejected" | "consumed";
  requested_by: string;
  decided_by: string | null;
  expires_at: string;
  decided_at: string | null;
  created_at: string;
};

const labels: Record<Approval["status"], string> = {
  pending: "Menunggu keputusan",
  approved: "Disetujui",
  rejected: "Ditolak",
  consumed: "Terselesaikan",
};
const tone: Record<Approval["status"], string> = {
  pending: "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  approved: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  rejected: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
  consumed: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};
const button = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900";
const ghost = "rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200";

async function api(path: string, method = "GET", body?: object) {
  const session = await getSupabaseClient()?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token) throw new Error("Masuk sebagai owner untuk mengelola approval.");
  const result = await fetch("/api/" + path, { method, cache: "no-store", headers: {
    Authorization: "Bearer " + token, "Content-Type": "application/json",
  }, body: body && JSON.stringify(body) });
  const data = await result.json();
  if (!result.ok) throw new Error(data.error || "Gagal memuat approval.");
  return data;
}

function time(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
}

export default function ApprovalsPanel() {
  const [configured, setConfigured] = useState<boolean | null>(isSupabaseConfigured ? null : false);
  const [approvals, setApprovals] = useState<Approval[]>([]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [now] = useState(() => Date.now());
  function load() {
    if (!isSupabaseConfigured) return;
    api("approvals").then((data) => {
      setConfigured(true);
      setApprovals(data.approvals || []);
      setMessage("");
    }, (e: unknown) => {
      setConfigured(false);
      setMessage(e instanceof Error ? e.message : "Gagal memuat approval.");
    });
  }
  useEffect(() => { load(); }, []);

  async function decide(id: string, decision: "approved" | "rejected") {
    setPending(true);
    setMessage("");
    try {
      await api("approvals", "POST", { id, decision });
      setMessage(decision === "approved" ? "Permintaan disetujui." : "Permintaan ditolak.");
      load();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Gagal menyimpan keputusan."); }
    finally { setPending(false); }
  }

  const waiting = approvals.filter((a) => a.status === "pending" && Date.parse(a.expires_at) > now);
  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm dark:bg-slate-900">
      <h2 className="text-xl font-bold">Approval Center</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Semua operasi berisiko (perubahan harga, listing, penyesuaian stok) memerlukan persetujuan owner di sini sebelum dieksekusi backend.
      </p>

      {configured === false && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">{message || "Penyimpanan approval belum siap. Pastikan migrasi database sudah diterapkan."}</p>}
      {configured === null && !message && <p role="status" className="mt-3 text-sm">Memuat approval…</p>}
      {configured && (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          {waiting.length} permintaan menunggu keputusan · {approvals.length} total
        </p>
      )}

      {configured && approvals.length > 0 && (
        <div className="mt-4 space-y-3">
          {approvals.map((a) => {
            const expired = a.status === "pending" && Date.parse(a.expires_at) <= now;
            return (
              <div key={a.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-bold ${tone[a.status]}`}>
                        {labels[a.status]}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {a.resource_type}
                      </span>
                      {expired && <span className="text-xs font-semibold text-rose-600">Kedaluwarsa</span>}
                    </div>
                    <p className="mt-2 break-all font-mono text-xs text-slate-500 dark:text-slate-400">resource {a.resource_id}</p>
                    <p className="mt-1 text-xs text-slate-400">hash {a.payload_hash.slice(0, 12)}…</p>
                    <div className="mt-2 grid gap-1 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-2">
                      <span>Dibuat {time(a.created_at)} WIB</span>
                      <span>Kedaluwarsa {time(a.expires_at)} WIB</span>
                      {a.decided_at && <span>Diputuskan {time(a.decided_at)} WIB</span>}
                    </div>
                  </div>
                  {a.status === "pending" && !expired && (
                    <div className="flex shrink-0 gap-2">
                      <button type="button" className={button} disabled={pending} onClick={() => void decide(a.id, "approved")}>Setujui</button>
                      <button type="button" className={ghost} disabled={pending} onClick={() => void decide(a.id, "rejected")}>Tolak</button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {configured && approvals.length === 0 && !message && (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm font-medium text-slate-500 dark:border-slate-700">
          Belum ada permintaan approval.
        </div>
      )}

      {message && configured && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">{message}</p>}
    </section>
  );
}


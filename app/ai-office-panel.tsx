"use client";

import { useEffect, useState } from "react";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

type Status = {
  runtime: { state: "ready"; kind: string; model: string } | { state: "not_configured"; reason: string };
  storageReady: boolean;
  agents: { key: string; name: string; role: string; available: boolean }[];
  arkaTools: { name: string; description: string }[];
};
type Conversation = { id: string; title: string; updated_at: string };
type Msg = { id: string; role: "user" | "assistant"; content: string };
type TaskRow = { id: string; instruction: string; status: string; error: string | null; created_at: string; tools: { tool: string; status: string }[] };

const button = "rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900";
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800";
const statusTone: Record<string, string> = {
  completed: "text-emerald-600", failed: "text-rose-600", running: "text-sky-600", pending: "text-slate-500", cancelled: "text-slate-500", waiting_approval: "text-amber-600",
};

async function api(path: string, method = "GET", body?: object) {
  const session = await getSupabaseClient()?.auth.getSession();
  const token = session?.data.session?.access_token;
  if (!token) throw new Error("Masuk sebagai owner untuk memakai AI Office.");
  const res = await fetch("/api/ai/" + path, { method, cache: "no-store", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.reason || data.error || "Permintaan gagal.");
  return data;
}

const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export default function AiOfficePanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"chat" | "tasks">("chat");

  function refreshLists() {
    api("chat").then((d) => setConversations(d.conversations || []), () => {});
    api("tasks").then((d) => setTasks(d.tasks || []), () => {});
  }
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    api("status").then((d) => { setStatus(d); if (d.storageReady) refreshLists(); }, (e: unknown) => setLoadError(errText(e, "Gagal memuat AI Office.")));
  }, []);

  function open(id: string) {
    setActiveId(id);
    setNotice("");
    api("chat?conversation=" + id).then((d) => setMessages(d.messages || []), (e: unknown) => setNotice(errText(e, "Gagal memuat percakapan.")));
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setBusy(true);
    setNotice("");
    setMessages((m) => [...m, { id: "pending-" + m.length, role: "user", content: text }]);
    setInput("");
    try {
      const d = await api("chat", "POST", { message: text, conversation_id: activeId || undefined });
      setActiveId(d.conversation_id);
      setMessages((m) => [...m, { id: d.task_id, role: "assistant", content: d.reply }]);
    } catch (e) {
      setNotice(errText(e, "Gagal mengirim pesan."));
    } finally {
      setBusy(false);
      refreshLists();
    }
  }

  function rename(c: Conversation) {
    const title = window.prompt("Judul baru", c.title)?.trim();
    if (title) api("chat", "POST", { action: "rename", id: c.id, title }).then(refreshLists, (e: unknown) => setNotice(errText(e, "Gagal mengganti judul.")));
  }
  function archive(c: Conversation) {
    api("chat", "POST", { action: "archive", id: c.id }).then(() => {
      if (activeId === c.id) { setActiveId(""); setMessages([]); }
      refreshLists();
    }, (e: unknown) => setNotice(errText(e, "Gagal mengarsipkan.")));
  }
  function newChat() { setActiveId(""); setMessages([]); setNotice(""); }

  const ready = status?.runtime.state === "ready";
  const canSend = ready && !!status?.storageReady;

  return (
    <section className="rounded-2xl bg-white p-5 shadow-sm dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">AI Office</h2>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${ready ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
          {status ? (status.runtime.state === "ready" ? `Siap · ${status.runtime.kind} · ${status.runtime.model}` : "Not Configured") : "Memeriksa…"}
        </span>
      </div>
      {loadError && <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">{loadError}</p>}
      {status?.runtime.state === "not_configured" && (
        <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-300">AI belum dikonfigurasi: {status.runtime.reason} Tidak ada jawaban palsu yang ditampilkan.</p>
      )}
      {status && !status.storageReady && (
        <p role="alert" className="mt-3 text-sm text-amber-800 dark:text-amber-300">Penyimpanan AI Office belum siap. Terapkan migrasi 202612010008 di Supabase.</p>
      )}

      {status && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[220px_1fr_240px]">
          <aside className="space-y-2">
            <p className="text-xs font-bold uppercase text-slate-400">Karyawan AI</p>
            {status.agents.map((a) => (
              <div key={a.key} className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
                <p className="font-semibold">{a.name} <span className="text-xs font-normal text-slate-500">{a.available ? "aktif" : "segera hadir"}</span></p>
                <p className="text-xs text-slate-500">{a.role}</p>
              </div>
            ))}
            <button type="button" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" onClick={newChat}>+ Percakapan baru</button>
            {conversations.map((c) => (
              <div key={c.id} className={`rounded-lg border p-2 text-sm ${c.id === activeId ? "border-slate-900 dark:border-white" : "border-slate-200 dark:border-slate-700"}`}>
                <button type="button" className="block w-full truncate text-left font-medium" onClick={() => open(c.id)}>{c.title}</button>
                <div className="mt-1 flex gap-3 text-xs text-slate-500">
                  <button type="button" onClick={() => rename(c)}>Ganti nama</button>
                  <button type="button" onClick={() => archive(c)}>Arsip</button>
                </div>
              </div>
            ))}
          </aside>

          <div className="min-w-0">
            <div className="mb-3 flex gap-3 text-sm font-semibold">
              <button type="button" className={tab === "chat" ? "underline" : "text-slate-500"} onClick={() => setTab("chat")}>Chat Arka</button>
              <button type="button" className={tab === "tasks" ? "underline" : "text-slate-500"} onClick={() => setTab("tasks")}>Task Center ({tasks.length})</button>
            </div>
            {tab === "chat" ? (
              <>
                <div className="min-h-[240px] space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  {messages.length === 0 && (
                    <p className="text-sm text-slate-500">Tanyakan pada Arka, misalnya “Apa kondisi bisnis saya sekarang?” atau “Topi mana yang paling lama belum laku?”.</p>
                  )}
                  {messages.map((m) => (
                    <div key={m.id} className={m.role === "user" ? "text-right" : ""}>
                      <p className={`inline-block max-w-full whitespace-pre-wrap rounded-xl px-3 py-2 text-left text-sm ${m.role === "user" ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-slate-100 dark:bg-slate-800"}`}>{m.content}</p>
                    </div>
                  ))}
                  {busy && <p role="status" className="text-sm text-sky-600">Permintaan sedang diproses oleh runtime AI…</p>}
                </div>
                {notice && <p role="alert" className="mt-2 text-sm text-rose-600">{notice}</p>}
                <div className="mt-3 flex gap-2">
                  <input
                    className={field}
                    value={input}
                    maxLength={4000}
                    disabled={!canSend}
                    placeholder={canSend ? "Tulis pesan untuk Arka…" : "AI belum dikonfigurasi"}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void send(); }}
                  />
                  <button type="button" className={button} disabled={!canSend || busy || !input.trim()} onClick={() => void send()}>Kirim</button>
                </div>
              </>
            ) : (
              <div className="space-y-2">
                {tasks.length === 0 && <p className="text-sm text-slate-500">Belum ada task.</p>}
                {tasks.map((t) => (
                  <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                    <p className="line-clamp-2 font-medium">{t.instruction}</p>
                    <p className={`mt-1 text-xs font-bold ${statusTone[t.status] || ""}`}>{t.status}</p>
                    {t.error && <p className="mt-1 text-xs text-rose-600">{t.error}</p>}
                    {t.tools.length > 0 && <p className="mt-1 text-xs text-slate-500">Tools: {t.tools.map((x) => x.tool).join(", ")}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <aside className="space-y-2 text-sm">
            <p className="text-xs font-bold uppercase text-slate-400">Tools Arka (read-only)</p>
            <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {status.arkaTools.map((t) => <li key={t.name} title={t.description}><span className="font-mono">{t.name}</span></li>)}
            </ul>
            <p className="text-xs text-slate-500">Arka hanya membaca data. Perubahan harga, stok, dan listing butuh persetujuan di Approval Center.</p>
          </aside>
        </div>
      )}
    </section>
  );
}


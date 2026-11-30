import { NextResponse } from "next/server";
import { ensureArka, type AiAccess } from "@/lib/ai/arka";
import { resolveRuntime } from "@/lib/ai/provider";
import { runArkaTurn } from "@/lib/ai/run";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/safety";
import { getWorkspace, isOwner } from "@/lib/supabase-admin";

export const maxDuration = 60;
const json = (b: unknown, s = 200) => NextResponse.json(b, { status: s, headers: { "Cache-Control": "no-store" } });
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const NOT_READY = "Penyimpanan AI Office belum siap. Terapkan migrasi database.";

async function access(request: Request): Promise<{ a: AiAccess } | { res: Response }> {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return { res: json({ error: "Login diperlukan." }, 401) };
  if (!isOwner(requester)) return { res: json({ error: "AI Office hanya untuk owner." }, 403) };
  return { a: { db, workspaceId: owner, actorId: requester.id, owner: true } };
}

export async function GET(request: Request) {
  const got = await access(request);
  if ("res" in got) return got.res;
  const { db, workspaceId } = got.a;
  const url = new URL(request.url);
  const conversationId = url.searchParams.get("conversation");

  if (conversationId) {
    if (!uuid.test(conversationId)) return json({ error: "ID percakapan tidak valid." }, 400);
    const { data, error } = await db.from("ai_messages").select("id,role,content,task_id,created_at")
      .eq("workspace_id", workspaceId).eq("conversation_id", conversationId).in("role", ["user", "assistant"])
      .order("created_at", { ascending: true }).limit(200);
    if (error) return json({ error: NOT_READY }, 503);
    return json({ messages: data || [] });
  }

  const archived = url.searchParams.get("archived") === "1";
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  let query = db.from("ai_conversations").select("id,title,archived,updated_at,created_at")
    .eq("workspace_id", workspaceId).eq("archived", archived).order("updated_at", { ascending: false }).limit(50);
  if (q) query = query.ilike("title", `%${q.replace(/[%_]/g, "")}%`);
  const { data, error } = await query;
  if (error) return json({ error: NOT_READY }, 503);
  return json({ conversations: data || [] });
}

export async function POST(request: Request) {
  const got = await access(request);
  if ("res" in got) return got.res;
  const a = got.a;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Permintaan tidak valid." }, 400);

  if (body.action === "rename" || body.action === "archive") {
    if (!uuid.test(String(body.id))) return json({ error: "ID percakapan tidak valid." }, 400);
    const patch = body.action === "rename"
      ? { title: String(body.title || "").trim().slice(0, 80) }
      : { archived: body.archived !== false };
    if ("title" in patch && !patch.title) return json({ error: "Judul tidak boleh kosong." }, 400);
    const { data, error } = await a.db.from("ai_conversations").update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", body.id).eq("workspace_id", a.workspaceId).select("id,title,archived").maybeSingle();
    if (error) return json({ error: NOT_READY }, 503);
    if (!data) return json({ error: "Percakapan tidak ditemukan." }, 404);
    await a.db.from("ai_activity_logs").insert({ workspace_id: a.workspaceId, actor: a.actorId, action: `conversation.${body.action}`, detail: { id: data.id } });
    return json({ conversation: data });
  }

  // Default action: send a message to Arka.
  const text = String(body.message || "").trim();
  if (!text) return json({ error: "Pesan tidak boleh kosong." }, 400);
  if (text.length > MAX_MESSAGE_CHARS) return json({ error: `Pesan terlalu panjang (maks ${MAX_MESSAGE_CHARS} karakter).` }, 400);

  // Refuse honestly before storing anything when no real runtime exists.
  const runtime = resolveRuntime();
  if (runtime.state !== "ready") return json({ error: "AI belum dikonfigurasi.", reason: runtime.reason, state: "not_configured" }, 503);

  const { agent, error: agentError } = await ensureArka(a);
  if (!agent) return json({ error: agentError || NOT_READY }, 503);
  if (!agent.enabled) return json({ error: "Agent Arka sedang dinonaktifkan." }, 409);

  let conversationId = body.conversation_id ? String(body.conversation_id) : "";
  if (conversationId) {
    if (!uuid.test(conversationId)) return json({ error: "ID percakapan tidak valid." }, 400);
    const { data } = await a.db.from("ai_conversations").select("id").eq("id", conversationId).eq("workspace_id", a.workspaceId).eq("agent_id", agent.id).maybeSingle();
    if (!data) return json({ error: "Percakapan tidak ditemukan." }, 404);
  } else {
    const title = text.replace(/\s+/g, " ").slice(0, 60);
    const { data, error } = await a.db.from("ai_conversations").insert({ workspace_id: a.workspaceId, agent_id: agent.id, title }).select("id").single();
    if (error || !data) return json({ error: NOT_READY }, 503);
    conversationId = String(data.id);
  }

  const result = await runArkaTurn(a, agent, conversationId, text, runtime);
  if (!result.ok) return json({ error: result.error, conversation_id: conversationId, task_id: result.taskId, state: "failed" }, 502);
  return json({ conversation_id: conversationId, task_id: result.taskId, reply: result.reply, tools: result.tools, usage: result.usage, model: runtime.model });
}

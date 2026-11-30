import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
const json = (b: unknown, s = 200) => NextResponse.json(b, { status: s, headers: { "Cache-Control": "no-store" } });
const idPattern = /^[\da-f-]{36}$/i;
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function GET(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  const { data, error } = await db.from("listing_drafts").select("*").eq("workspace_id", owner).order("created_at", { ascending: false }).limit(100);
  if (error) return json({ error: "Penyimpanan draft belum siap." }, 503);
  return json({ drafts: data || [] });
}
export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (requester.id !== owner) return json({ error: "Draft dikelola pemilik workspace." }, 403);
  const body = await request.json().catch(() => null);
  if (!body || !idPattern.test(String(body.mapping_id)) || !idPattern.test(String(body.account_id)) || !String(body.title || "").trim()) return json({ error: "Mapping, akun, dan judul wajib valid." }, 400);
  const price = Number(body.price), stock = Number(body.stock);
  if (!Number.isFinite(price) || price < 0 || !Number.isInteger(stock) || stock < 0) return json({ error: "Harga atau stok tidak valid." }, 400);
  const payload = { title: String(body.title).trim(), price, stock, currency: typeof body.currency === "string" ? body.currency : "IDR", attributes: body.attributes || {} };
  const { data: mapping } = await db.from("product_mappings").select("id,workspace_id,inventory_id,listing_id,account_id,mapping_status").eq("id", body.mapping_id).eq("workspace_id", owner).eq("mapping_status", "confirmed").maybeSingle();
  if (!mapping || mapping.account_id !== body.account_id) return json({ error: "Mapping terkonfirmasi tidak ditemukan." }, 404);
  const { data: draft, error } = await db.from("listing_drafts").insert({ id: randomUUID(), workspace_id: owner, mapping_id: mapping.id, account_id: mapping.account_id, title: payload.title, price, stock, currency: payload.currency, payload, status: "draft", created_by: owner }).select("*").single();
  if (error) return json({ error: "Gagal menyimpan draft." }, 503);
  const { data: approval, error: approvalError } = await db.from("approvals").insert({ workspace_id: owner, resource_type: "listing_draft", resource_id: draft.id, payload_hash: hash(payload), status: "pending", requested_by: owner, expires_at: new Date(Date.now() + 24 * 3600_000).toISOString() }).select("*").single();
  if (approvalError) return json({ error: "Draft tersimpan tetapi approval gagal dibuat." }, 503);
  return json({ draft, approval }, 201);
}

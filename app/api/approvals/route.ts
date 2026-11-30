import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
const json = (b: unknown, s = 200) => NextResponse.json(b, { status: s, headers: { "Cache-Control": "no-store" } });
const uuid = /^[\da-f-]{36}$/i;
const digest = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
export async function GET(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  const { data, error } = await db.from("approvals").select("*").eq("workspace_id", owner).order("created_at", { ascending: false }).limit(100);
  if (error) return json({ error: "Penyimpanan approval belum siap." }, 503);
  return json({ approvals: data || [] });
}
export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (requester.id !== owner) return json({ error: "Approval hanya dapat diputuskan owner." }, 403);
  const body = await request.json().catch(() => null);
  if (!body || !uuid.test(String(body.id)) || !["approved", "rejected"].includes(body.decision)) return json({ error: "Keputusan approval tidak valid." }, 400);
  const { data: approval, error } = await db.from("approvals").select("*").eq("id", body.id).eq("workspace_id", owner).maybeSingle();
  if (error) return json({ error: "Penyimpanan approval belum siap." }, 503);
  if (!approval) return json({ error: "Approval tidak ditemukan." }, 404);
  if (approval.status !== "pending" || Date.parse(approval.expires_at) <= Date.now()) return json({ error: "Approval sudah kedaluwarsa atau telah diputuskan." }, 409);
  if (approval.resource_type === "listing_draft") {
    const { data: draft } = await db.from("listing_drafts").select("id,payload,status").eq("id", approval.resource_id).eq("workspace_id", owner).maybeSingle();
    if (!draft || draft.status !== "draft" || digest(draft.payload) !== approval.payload_hash) return json({ error: "Payload draft berubah; minta approval baru." }, 409);
  }
  const next = body.decision === "approved" ? "approved" : "rejected";
  const { data: updated, error: updateError } = await db.from("approvals").update({ status: next, decided_by: owner, decided_at: new Date().toISOString() }).eq("id", approval.id).eq("status", "pending").select("*").maybeSingle();
  if (updateError) return json({ error: "Gagal menyimpan keputusan." }, 503);
  if (!updated) return json({ error: "Approval sudah diputuskan oleh proses lain." }, 409);
  if (next === "approved" && approval.resource_type === "listing_draft") await db.from("listing_drafts").update({ status: "approved", updated_at: new Date().toISOString() }).eq("id", approval.resource_id).eq("status", "draft");
  return json({ approval: updated });
}

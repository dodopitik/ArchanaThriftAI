import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/supabase-admin";
import { authorizeUrl, fingerprint, nonce, sandboxConfig } from "@/lib/shopee/sandbox";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  if (session.requester.id !== session.workspaceUserId) return json({ error: "Koneksi toko dikelola pemilik workspace." }, 403);
  if (!sandboxConfig()) return json({ configured: false });
  const { data, error } = await session.adminClient.from("marketplace_accounts")
    .select("id,shop_id,shop_name,health,checked_at").eq("workspace_id", session.workspaceUserId)
    .eq("platform", "shopee").eq("environment", "sandbox").order("shop_id");
  if (error) return json({ error: "Penyimpanan marketplace staging belum siap." }, 503);
  return json({ configured: true, accounts: data });
}

export async function POST(request: Request) {
  const session = await getWorkspace(request);
  if (!session.requester || !session.adminClient) return json({ error: "Login diperlukan." }, 401);
  if (session.requester.id !== session.workspaceUserId) return json({ error: "Khusus pemilik workspace." }, 403);
  const config = sandboxConfig();
  if (!config || new URL(request.url).origin !== new URL(config.redirect).origin) {
    return json({ error: "Konfigurasi sandbox atau domain callback staging belum sesuai." }, 503);
  }
  const state = nonce();
  const { data, error } = await session.adminClient.rpc("begin_shopee_authorization", { p_workspace: session.workspaceUserId, p_hash: fingerprint(state) });
  if (error) return json({ error: "Penyimpanan otorisasi belum siap." }, 503);
  if (!data) return json({ error: "Tunggu 15 detik sebelum menghubungkan ulang." }, 429);
  const response = json({ url: authorizeUrl(config, state) });
  response.cookies.set("__Host-archana-shopee", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 600 });
  return response;
}

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getClients } from "@/lib/supabase-admin";
import { fingerprint, sameNonce, sandboxClient, sandboxConfig, sealTokens, ShopeeFailure, validShop } from "@/lib/shopee/sandbox";

export async function GET(request: NextRequest) {
  const config = sandboxConfig();
  const clients = getClients();
  if (!config || !clients || new URL(config.redirect).origin !== request.nextUrl.origin) {
    return new Response("Callback staging belum siap.", { status: 503, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
  const back = (outcome: string) => {
    const target = new URL("/", config.redirect);
    target.searchParams.set("shopee_return", outcome);
    const response = NextResponse.redirect(target, 303);
    response.cookies.set("__Host-archana-shopee", "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  const params = request.nextUrl.searchParams;
  const state = params.get("state") || "";
  if (params.getAll("state").length !== 1 || !sameNonce(state, request.cookies.get("__Host-archana-shopee")?.value || "")) return back("failed");
  const db = clients.adminClient;
  // The delete with RETURNING is the single-use claim. It happens before exchanging the code.
  const { data: claim, error } = await db.from("shopee_authorizations").delete()
    .eq("state_hash", fingerprint(state)).gt("expires_at", new Date().toISOString()).select("workspace_id").maybeSingle();
  if (error || !claim) return back("failed");
  const owner = String(claim.workspace_id);
  let result = "failed";
  try {
    const user = (await db.auth.admin.getUserById(owner)).data.user;
    const code = params.get("code") || "";
    const shop = params.get("shop_id") || "";
    if (!user || user.app_metadata?.created_by || user.app_metadata?.status === "INACTIVE" || !validShop(shop)
      || params.getAll("shop_id").length !== 1 || params.getAll("code").length !== 1 || !code || code.length > 1024) {
      throw new ShopeeFailure("authorization");
    }
    const tokens = await sandboxClient(config).exchange(shop, code);
    const { error: saveError } = await db.from("marketplace_accounts").upsert({
      workspace_id: owner, platform: "shopee", environment: "sandbox", shop_id: shop,
      token_ciphertext: sealTokens(config, owner, shop, tokens), expires_at: tokens.expiresAt, revision: randomUUID(),
      refresh_started_at: null, health: "authorized", checked_at: null, shop_name: null,
    }, { onConflict: "workspace_id,platform,environment,shop_id" });
    if (saveError) throw new Error("storage");
    result = "authorized";
  } catch (e) {
    result = e instanceof ShopeeFailure ? e.category : "failed";
  }
  await db.from("marketplace_api_logs").insert({ workspace_id: owner, action: "authorize", outcome: result });
  return back(result === "authorized" ? "done" : "failed");
}

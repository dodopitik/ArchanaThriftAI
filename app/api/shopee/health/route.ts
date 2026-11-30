import { randomUUID } from "node:crypto";
import { getWorkspace } from "@/lib/supabase-admin";
import { readTokens, sandboxClient, sandboxConfig, sealTokens, ShopeeFailure } from "@/lib/shopee/sandbox";

export async function POST(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return Response.json({ error: "Login diperlukan." }, { status: 401 });
  if (requester.id !== owner) return Response.json({ error: "Khusus pemilik workspace." }, { status: 403 });
  const config = sandboxConfig();
  if (!config) return Response.json({ error: "Sandbox belum dikonfigurasi." }, { status: 503 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !/^[\da-f-]{36}$/i.test(body.id)) return Response.json({ error: "ID akun tidak valid." }, { status: 400 });
  const scoped = () => db.from("marketplace_accounts").select("*").eq("workspace_id", owner)
    .eq("id", body.id).eq("environment", "sandbox").eq("platform", "shopee");
  const { data: account, error } = await scoped().maybeSingle();
  if (error) return Response.json({ error: "Penyimpanan staging belum siap." }, { status: 503 });
  if (!account) return Response.json({ error: "Akun tidak ditemukan." }, { status: 404 });
  let revision = String(account.revision);
  const time = new Date().toISOString();
  // Advance last-check atomically to enforce a per-account cooldown across serverless instances.
  let claim = db.from("marketplace_accounts").update({ checked_at: time }).eq("id", account.id).eq("workspace_id", owner).eq("revision", revision);
  if (account.checked_at) {
    if (Date.parse(time) - Date.parse(account.checked_at) < 15_000) return Response.json({ error: "Tunggu 15 detik sebelum memeriksa lagi." }, { status: 429 });
    claim = claim.eq("checked_at", account.checked_at);
  } else claim = claim.is("checked_at", null);
  const attempt = await claim.select("id").maybeSingle();
  if (!attempt.data || attempt.error) return Response.json({ error: "Pemeriksaan belum dapat dimulai." }, { status: 409 });
  const api = sandboxClient(config);
  let status: "healthy" | ShopeeFailure["category"] = "healthy";
  let name: string | undefined;
  try {
    const shop = String(account.shop_id);
    let pair = readTokens(config, owner, shop, account.token_ciphertext);
    if (Date.parse(pair.expiresAt) <= Date.now() + 60_000) {
      // An ambiguous refresh must be resolved by reauthorization, never by reusing a rotating token.
      if (account.refresh_started_at) throw new ShopeeFailure("authorization");
      const lock = await db.from("marketplace_accounts").update({ refresh_started_at: time })
        .eq("id", account.id).eq("workspace_id", owner).eq("revision", revision).is("refresh_started_at", null).select("id").maybeSingle();
      if (!lock.data || lock.error) throw new ShopeeFailure("unavailable");
      pair = await api.refresh(shop, pair.refresh);
      const nextRevision = randomUUID();
      const saved = await db.from("marketplace_accounts").update({ token_ciphertext: sealTokens(config, owner, shop, pair),
        expires_at: pair.expiresAt, refresh_started_at: null, revision: nextRevision })
        .eq("workspace_id", owner).eq("id", account.id).eq("revision", revision).select("id").maybeSingle();
      if (!saved.data || saved.error) throw new ShopeeFailure("unavailable");
      revision = nextRevision;
    }
    name = await api.shop(shop, pair.access);
  } catch (e) {
    status = e instanceof ShopeeFailure ? e.category : "unavailable";
  }
  const saved = await db.from("marketplace_accounts").update({ health: status, ...(name ? { shop_name: name } : {}) })
    .eq("workspace_id", owner).eq("id", account.id).eq("revision", revision).eq("checked_at", time).select("id").maybeSingle();
  if (!saved.data || saved.error) return Response.json({ error: "Akun berubah selama pemeriksaan. Muat ulang." }, { status: 409 });
  await db.from("marketplace_api_logs").insert({ workspace_id: owner, action: "shop_health", outcome: status });
  return Response.json({ health: status });
}

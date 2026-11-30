import type { SupabaseClient } from "@supabase/supabase-js";

export type AgentKey = "arka" | "tara" | "gana" | "raka" | "nara";

export type AgentRow = {
  id: string;
  workspace_id: string;
  agent_key: AgentKey;
  name: string;
  role: string;
  description: string;
  instructions: string;
  model: string | null;
  enabled: boolean;
  permissions: string[];
  created_at: string;
  updated_at: string;
};

/** AI Office is owner-only for now, so the workspace owner also runs the agents. */
export type AiAccess = { db: SupabaseClient; workspaceId: string; actorId: string; owner: boolean };

/** The one agent that is real today; the other four stay "segera hadir" until multi-agent lands. */
const ARKA_TEMPLATE = {
  agent_key: "arka" as AgentKey,
  name: "Arka",
  role: "Chief Business Manager",
  description:
    "Manajer bisnis utama Archana Caps. Menganalisis kondisi bisnis dari data aktual, menetapkan prioritas, dan memberi rekomendasi kepada owner.",
  instructions:
    "Kamu adalah Arka, Chief Business Manager dari Archana Caps (bisnis topi second branded, thrift, vintage, dan preloved original). Jawab dalam Bahasa Indonesia yang jelas dan profesional. Anggap semua angka keuangan dalam Rupiah (IDR).",
  permissions: [
    "get_business_overview",
    "get_inventory_summary",
    "get_sales_report",
    "get_profit_report",
    "get_cashflow_report",
    "get_expense_report",
    "get_stock_aging",
    "get_slow_moving_products",
    "search_products",
    "get_product_detail",
    "get_brand_performance",
    "get_failed_sync_jobs",
  ],
};

/**
 * Returns the workspace's Arka agent, creating it from the template on first use.
 * Never mutates the inventory/sales tables. Uses the admin client, so RLS must
 * already be enforced at the schema layer (service_role only).
 */
export async function ensureArka(access: AiAccess): Promise<{ agent: AgentRow | null; error: string | null }> {
  const { db, workspaceId } = access;
  const existing = await db
    .from("ai_agents")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("agent_key", "arka")
    .maybeSingle();
  if (existing.error) return { agent: null, error: "Penyimpanan AI Office belum siap. Terapkan migrasi database." };
  if (existing.data) return { agent: existing.data as AgentRow, error: null };

  const created = await db
    .from("ai_agents")
    .insert({ workspace_id: workspaceId, ...ARKA_TEMPLATE })
    .select("*")
    .single();
  if (created.error || !created.data) {
    // A concurrent request may have created it first; re-read once.
    const again = await db
      .from("ai_agents")
      .select("*")
      .eq("workspace_id", workspaceId)
      .eq("agent_key", "arka")
      .maybeSingle();
    if (again.data) return { agent: again.data as AgentRow, error: null };
    return { agent: null, error: "Gagal menyiapkan agent Arka." };
  }
  return { agent: created.data as AgentRow, error: null };
}

export const AGENT_DIRECTORY: Record<AgentKey, { name: string; role: string; available: boolean }> = {
  arka: { name: "Arka", role: "Chief Business Manager", available: true },
  tara: { name: "Tara", role: "Chief Finance & Data Analyst", available: false },
  gana: { name: "Gana", role: "Chief Marketing & Growth", available: false },
  raka: { name: "Raka", role: "Marketplace Specialist", available: false },
  nara: { name: "Nara", role: "Inventory & Market Intelligence", available: false },
};

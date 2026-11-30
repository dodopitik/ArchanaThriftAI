import type { SupabaseClient } from "@supabase/supabase-js";

/** Continue to an empty page even when the project's server-side cap is below our requested limit. */
export async function readWorkspaceRecords(client: SupabaseClient, workspace: string, table: "hats" | "expenses") {
  type Row = Record<string, unknown> & { id: string };
  const rows: Row[] = [];
  let cursor = "";
  while (true) {
    let page = client.from(table).select("*").eq("user_id", workspace).order("id").limit(250);
    if (cursor) page = page.gt("id", cursor);
    const { data, error } = await page;
    if (error) return { data: null, error };
    if (!data.length) break;
    for (const row of data) {
      if (typeof row.id !== "string" || row.id <= cursor) {
        return { data: null, error: { message: "Urutan data stok atau keuangan tidak konsisten. Muat ulang." } };
      }
      cursor = row.id;
      rows.push(row as Row);
    }
  }
  const field = table === "hats" ? "created_at" : "expense_date";
  rows.sort((a, b) => Date.parse(String(b[field])) - Date.parse(String(a[field])) || a.id.localeCompare(b.id));
  return { data: rows, error: null };
}

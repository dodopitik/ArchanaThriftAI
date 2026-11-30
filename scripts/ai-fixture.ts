import type { AgentRow, AiAccess } from "../lib/ai/arka";

export const OWNER = "00000000-0000-4000-a000-000000000001";
export const AGENT_ID = "00000000-0000-4000-a000-0000000000a1";
export const CONVO = "00000000-0000-4000-a000-0000000000c1";

/** Minimal chainable stand-in for the Supabase client; records inserts/updates per table. */
export function fakeDb(seed: Record<string, Record<string, unknown>[]> = {}) {
  const tables: Record<string, Record<string, unknown>[]> = {
    ai_tasks: [], ai_messages: [], ai_tool_executions: [], ai_usage_logs: [], ai_conversations: [], hats: [], expenses: [], ...seed,
  };
  let seq = 0;
  const from = (table: string) => {
    const filters: [string, unknown][] = [];
    let mode: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> = {};
    let inserted: Record<string, unknown> | null = null;
    let after = "";
    const apply = () =>
      (tables[table] || [])
        .filter((r) => filters.every(([k, v]) => r[k] === v))
        // Mirrors PostgREST keyset paging (.order("id").gt("id", cursor)) used by readWorkspaceRecords.
        .filter((r) => !after || String(r.id) > after)
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .slice(0, 250);
    const q: Record<string, unknown> = {
      select: () => q,
      insert: (row: Record<string, unknown>) => {
        mode = "insert";
        inserted = { id: `id-${++seq}`, ...row };
        (tables[table] ||= []).push(inserted);
        return q;
      },
      update: (row: Record<string, unknown>) => { mode = "update"; payload = row; return q; },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      gt: (_k: string, v: unknown) => { after = String(v); return q; },
      in: () => q, order: () => q, limit: () => q,
      single: () => Promise.resolve({ data: inserted, error: null }),
      then: (resolve: (v: unknown) => unknown) => {
        if (mode === "update") apply().forEach((r) => Object.assign(r, payload));
        return resolve({ data: mode === "insert" ? inserted : apply(), error: null });
      },
    };
    return q;
  };
  return { tables, client: { from } as unknown as AiAccess["db"] };
}

export const access = (db: AiAccess["db"]): AiAccess => ({ db, workspaceId: OWNER, actorId: OWNER, owner: true });

export const agent = (permissions: string[]): AgentRow => ({
  id: AGENT_ID, workspace_id: OWNER, agent_key: "arka", name: "Arka", role: "CBM", description: "", instructions: "x",
  model: null, enabled: true, permissions, created_at: "", updated_at: "",
});

export const READY = { state: "ready", runtime: "provider", baseUrl: "https://llm.example.com/v1", model: "m" } as const;

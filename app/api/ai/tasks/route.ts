import { NextResponse } from "next/server";
import { getWorkspace, isOwner } from "@/lib/supabase-admin";

const json = (b: unknown, s = 200) => NextResponse.json(b, { status: s, headers: { "Cache-Control": "no-store" } });

/** Task Center feed: persisted AI tasks with their tool-usage summaries (never reasoning traces). */
export async function GET(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (!isOwner(requester)) return json({ error: "AI Office hanya untuk owner." }, 403);

  const { data: tasks, error } = await db.from("ai_tasks")
    .select("id,agent_id,conversation_id,instruction,status,error,started_at,completed_at,created_at")
    .eq("workspace_id", owner).order("created_at", { ascending: false }).limit(50);
  if (error) return json({ error: "Penyimpanan AI Office belum siap. Terapkan migrasi database." }, 503);

  const ids = (tasks || []).map((t) => t.id);
  const tools: Record<string, { tool: string; status: string }[]> = {};
  if (ids.length) {
    const { data } = await db.from("ai_tool_executions").select("task_id,tool,status").eq("workspace_id", owner).in("task_id", ids).order("created_at");
    for (const row of data || []) (tools[row.task_id] ||= []).push({ tool: row.tool, status: row.status });
  }
  return json({ tasks: (tasks || []).map((t) => ({ ...t, tools: tools[t.id] || [] })) });
}

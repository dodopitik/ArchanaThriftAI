import { NextResponse } from "next/server";
import { AGENT_DIRECTORY } from "@/lib/ai/arka";
import { resolveRuntime } from "@/lib/ai/provider";
import { READ_TOOLS } from "@/lib/ai/tools";
import { getWorkspace, isOwner } from "@/lib/supabase-admin";

const json = (b: unknown, s = 200) => NextResponse.json(b, { status: s, headers: { "Cache-Control": "no-store" } });

/** Reports real runtime readiness. Never exposes keys; "not_configured" is a first-class answer. */
export async function GET(request: Request) {
  const { requester, workspaceUserId: owner, adminClient: db } = await getWorkspace(request);
  if (!requester || !db || !owner) return json({ error: "Login diperlukan." }, 401);
  if (!isOwner(requester)) return json({ error: "AI Office hanya untuk owner." }, 403);

  const runtime = resolveRuntime();
  const probe = await db.from("ai_agents").select("id", { head: true, count: "exact" }).eq("workspace_id", owner);
  const storageReady = !probe.error;

  return json({
    runtime: runtime.state === "ready"
      ? { state: "ready", kind: runtime.runtime, model: runtime.model }
      : { state: "not_configured", reason: runtime.reason },
    storageReady,
    agents: Object.entries(AGENT_DIRECTORY).map(([key, a]) => ({ key, ...a })),
    arkaTools: READ_TOOLS.map((t) => ({ name: t.name, description: t.description })),
  });
}

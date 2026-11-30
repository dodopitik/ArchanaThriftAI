import type { AgentRow, AiAccess } from "@/lib/ai/arka";
import { chatCompletion, type ChatMessage, type RuntimeStatus } from "@/lib/ai/provider";
import { HISTORY_LIMIT, MAX_MESSAGE_CHARS, MAX_TOOL_ITERATIONS, SAFETY_RULES } from "@/lib/ai/safety";
import { READ_TOOLS, runReadTool } from "@/lib/ai/tools";

export type RunResult =
  | { ok: true; taskId: string; reply: string; tools: { tool: string; ok: boolean }[]; usage: { input: number; output: number } }
  | { ok: false; taskId: string | null; error: string };

function toolDefinitions(allowed: string[]) {
  return READ_TOOLS.filter((t) => allowed.includes(t.name)).map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

/** Run one Arka turn against the live runtime. Persists the task, tool executions, usage, and (only on success) the reply. */
export async function runArkaTurn(
  access: AiAccess,
  agent: AgentRow,
  conversationId: string,
  userText: string,
  runtime: Extract<RuntimeStatus, { state: "ready" }>,
): Promise<RunResult> {
  const { db, workspaceId } = access;
  const text = userText.trim().slice(0, MAX_MESSAGE_CHARS);
  const now = () => new Date().toISOString();

  const { data: task, error: taskError } = await db
    .from("ai_tasks")
    .insert({ workspace_id: workspaceId, conversation_id: conversationId, agent_id: agent.id, instruction: text, status: "running", started_at: now() })
    .select("id")
    .single();
  if (taskError || !task) return { ok: false, taskId: null, error: "Gagal membuat task AI." };
  const taskId = String(task.id);

  await db.from("ai_messages").insert({ workspace_id: workspaceId, conversation_id: conversationId, role: "user", content: text, task_id: taskId });

  const fail = async (error: string): Promise<RunResult> => {
    await db.from("ai_tasks").update({ status: "failed", error, completed_at: now(), updated_at: now() }).eq("id", taskId);
    await db.from("ai_usage_logs").insert({ workspace_id: workspaceId, agent_id: agent.id, task_id: taskId, model: runtime.model, status: "error" });
    return { ok: false, taskId, error };
  };

  // Bounded history, oldest first. The just-inserted user message is part of it.
  const { data: past } = await db
    .from("ai_messages")
    .select("role,content")
    .eq("conversation_id", conversationId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  const history: ChatMessage[] = (past || []).reverse().map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content) }));

  const allowed = agent.permissions;
  const messages: ChatMessage[] = [{ role: "system", content: `${agent.instructions}\n\n${SAFETY_RULES}` }, ...history];
  const tools = toolDefinitions(allowed);
  const executed: { tool: string; ok: boolean }[] = [];
  const usage = { input: 0, output: 0 };

  try {
    for (let step = 0; step <= MAX_TOOL_ITERATIONS; step++) {
      const done = await chatCompletion(runtime, messages, { tools, sessionId: conversationId });
      usage.input += done.usage.input;
      usage.output += done.usage.output;
      const calls = done.message.tool_calls || [];

      if (!calls.length) {
        const reply = (done.message.content || "").trim();
        if (!reply) return await fail("Runtime AI mengembalikan jawaban kosong.");
        await db.from("ai_messages").insert({ workspace_id: workspaceId, conversation_id: conversationId, role: "assistant", content: reply, task_id: taskId });
        await db.from("ai_tasks").update({ status: "completed", result: reply.slice(0, 2000), completed_at: now(), updated_at: now() }).eq("id", taskId);
        await db.from("ai_usage_logs").insert({ workspace_id: workspaceId, agent_id: agent.id, task_id: taskId, model: done.model, input_tokens: usage.input, output_tokens: usage.output, status: "ok" });
        await db.from("ai_conversations").update({ updated_at: now() }).eq("id", conversationId);
        return { ok: true, taskId, reply, tools: executed, usage };
      }
      if (step === MAX_TOOL_ITERATIONS) return await fail("Batas iterasi tool tercapai sebelum jawaban akhir.");

      messages.push({ role: "assistant", content: done.message.content, tool_calls: calls });
      for (const call of calls) {
        const name = call.function.name;
        let input: Record<string, unknown> = {};
        try { input = JSON.parse(call.function.arguments || "{}"); } catch { input = {}; }
        // Server-side permission check: the model cannot call tools outside this agent's allow-list.
        const result = allowed.includes(name)
          ? await runReadTool(access, name, input)
          : { ok: false, tool: name, data: { error: "Tool tidak diizinkan untuk agent ini." } };
        executed.push({ tool: name, ok: result.ok });
        await db.from("ai_tool_executions").insert({ workspace_id: workspaceId, task_id: taskId, tool: name, input, output: result.data as object, status: result.ok ? "ok" : "error" });
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result.data).slice(0, 12000) });
      }
    }
    return await fail("Runtime AI tidak menghasilkan jawaban akhir.");
  } catch (e) {
    return await fail(e instanceof Error ? e.message : "Runtime AI gagal.");
  }
}

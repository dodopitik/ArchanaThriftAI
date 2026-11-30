import { isIP } from "node:net";

export type RuntimeStatus =
  | { state: "not_configured"; reason: string }
  | { state: "ready"; runtime: "hermes" | "provider"; baseUrl: string; model: string };

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
};

const PRIVATE_V4 = [/^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^0\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** Reject non-https, credentials in URL, and loopback/private/link-local hosts to avoid SSRF into internal networks. */
export function assertSafeBaseUrl(raw: string, allowLoopbackInDev = false): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Base URL tidak valid."); }
  if (url.username || url.password) throw new Error("Base URL tidak boleh berisi kredensial.");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const loopback = host === "localhost" || host === "::1" || host.startsWith("127.");
  if (allowLoopbackInDev && process.env.NODE_ENV !== "production" && loopback) return url;
  if (url.protocol !== "https:") throw new Error("Base URL harus memakai https.");
  const internal =
    loopback || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal") ||
    (isIP(host) === 4 && PRIVATE_V4.some((r) => r.test(host))) ||
    (isIP(host) === 6 && /^(fc|fd|fe80|::ffff:)/.test(host));
  if (internal) throw new Error("Base URL mengarah ke jaringan internal dan diblokir.");
  return url;
}

/** Resolve which runtime is usable from server env. Never reports ready without real credentials. */
export function resolveRuntime(): RuntimeStatus {
  const env = process.env;
  const hermesOn = String(env.HERMES_ENABLED || "").toLowerCase() === "true";
  if (hermesOn) {
    if (!env.HERMES_API_URL || !env.HERMES_API_KEY) {
      return { state: "not_configured", reason: "HERMES_ENABLED aktif tetapi HERMES_API_URL / HERMES_API_KEY belum diisi." };
    }
    try {
      const url = assertSafeBaseUrl(env.HERMES_API_URL, true);
      return { state: "ready", runtime: "hermes", baseUrl: url.toString().replace(/\/$/, ""), model: env.HERMES_MODEL || "hermes-agent" };
    } catch (e) {
      return { state: "not_configured", reason: e instanceof Error ? e.message : "HERMES_API_URL tidak valid." };
    }
  }
  const key = env.AI_PROVIDER_API_KEY || env.OPENAI_API_KEY;
  if (!key) return { state: "not_configured", reason: "Belum ada Hermes Gateway maupun API key AI provider. Isi HERMES_* atau AI_PROVIDER_API_KEY di server." };
  try {
    const url = assertSafeBaseUrl(env.AI_PROVIDER_BASE_URL || "https://api.openai.com/v1");
    return { state: "ready", runtime: "provider", baseUrl: url.toString().replace(/\/$/, ""), model: env.AI_DEFAULT_MODEL || "gpt-4o-mini" };
  } catch (e) {
    return { state: "not_configured", reason: e instanceof Error ? e.message : "AI_PROVIDER_BASE_URL tidak valid." };
  }
}

function secretFor(runtime: "hermes" | "provider") {
  return runtime === "hermes" ? process.env.HERMES_API_KEY : process.env.AI_PROVIDER_API_KEY || process.env.OPENAI_API_KEY;
}

export type Completion = {
  message: ChatMessage;
  usage: { input: number; output: number };
  model: string;
};

/** One OpenAI-compatible /chat/completions call with a hard timeout. Throws a sanitized error. */
export async function chatCompletion(
  status: Extract<RuntimeStatus, { state: "ready" }>,
  messages: ChatMessage[],
  options: { tools?: unknown[]; sessionId?: string; timeoutMs?: number } = {},
): Promise<Completion> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Authorization: `Bearer ${secretFor(status.runtime)}` };
  if (status.runtime === "hermes" && options.sessionId) headers["X-Hermes-Session-Id"] = options.sessionId;
  const body: Record<string, unknown> = { model: status.model, messages };
  // Hermes runs its own toolset (MCP); only plain providers receive our function definitions.
  if (status.runtime === "provider" && options.tools?.length) body.tools = options.tools;
  let res: Response;
  try {
    res = await fetch(`${status.baseUrl}/chat/completions`, {
      method: "POST", headers, body: JSON.stringify(body), redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? 45000),
    });
  } catch {
    throw new Error("Runtime AI tidak dapat dihubungi atau melewati batas waktu.");
  }
  if (!res.ok) throw new Error(`Runtime AI menolak permintaan (HTTP ${res.status}).`);
  const json = await res.json().catch(() => null);
  const message = json?.choices?.[0]?.message;
  if (!message) throw new Error("Respons runtime AI tidak valid.");
  return {
    message: { role: "assistant", content: message.content ?? null, tool_calls: message.tool_calls },
    usage: { input: Number(json?.usage?.prompt_tokens) || 0, output: Number(json?.usage?.completion_tokens) || 0 },
    model: String(json?.model || status.model),
  };
}

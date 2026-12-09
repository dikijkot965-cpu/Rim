import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { validateMcpToolArguments } from "./tool-arguments.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const SUPPORTED_PROTOCOLS = new Set(["2025-03-26", "2025-11-25"]);
const baseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, accept, mcp-protocol-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "Pragma": "no-cache",
  "X-Content-Type-Options": "nosniff"
};
const encoder = new TextEncoder();
const digest = async (value: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Connection = { id: string; owner_user_id: string; name: string; scopes: string[]; expires_at: string; revoked_at: string | null };
type ToolSpec = { name: string; description: string; scope: string; inputSchema: Record<string, unknown> };

const TOOL_SPECS: ToolSpec[] = [
  { name: "rim.identity.me", description: "Read the authenticated RIM account's own profile fields.", scope: "identity:read", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "rim.conversations.list", description: "List metadata for conversations this account belongs to. Secret chats and all E2E conversations are excluded; message bodies are never returned.", scope: "conversations:metadata:read", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, additionalProperties: false } },
  { name: "rim.conversations.messages", description: "Read recent plain-text messages only from a conversation this account belongs to. Secret chats, E2E conversations and encrypted message rows are excluded.", scope: "messages:read", inputSchema: { type: "object", properties: { conversation_id: { type: "string", format: "uuid" }, limit: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, required: ["conversation_id"], additionalProperties: false } },
  { name: "rim.finance.accounts", description: "Read this account's RIM closed-loop virtual-currency balances and active reservations. No transfers or issuance are available.", scope: "finance:read", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "rim.exchange.markets", description: "List RIM virtual-currency markets. Read-only; no order placement.", scope: "exchange:read", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "rim.exchange.order_book", description: "Read aggregated bids, asks and recent public trades for a RIM virtual-currency market.", scope: "exchange:read", inputSchema: { type: "object", properties: { market_id: { type: "string", format: "uuid" }, depth: { type: "integer", minimum: 1, maximum: 50, default: 20 } }, required: ["market_id"], additionalProperties: false } },
  { name: "rim.exchange.my_orders", description: "Read only the authenticated RIM account's own exchange orders.", scope: "exchange:read", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 50 } }, additionalProperties: false } }
];

function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}
function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}
function toolResult(value: unknown, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(value) }], isError };
}
function integerArg(value: unknown, fallback: number, min: number, max: number) {
  const n = value === undefined ? fallback : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max) throw new Error("invalid_arguments");
  return n;
}
async function authenticate(request: Request): Promise<Connection | null> {
  const authorization = request.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token.startsWith("rim_mcp_") || token.length < 48 || token.length > 128) return null;
  const { data, error } = await db.from("rim_mcp_connections")
    .select("id,owner_user_id,name,scopes,expires_at,revoked_at")
    .eq("token_hash", await digest(token)).maybeSingle();
  if (error || !data || data.revoked_at || Date.parse(data.expires_at) <= Date.now()) return null;
  return data as Connection;
}
async function recordAudit(connection: Connection, method: string, tool: string | null, result: "ok" | "denied" | "error", duration: number) {
  const { error } = await db.from("rim_mcp_audit").insert({
    connection_id: connection.id, owner_user_id: connection.owner_user_id,
    method, tool_name: tool, result_code: result, duration_ms: Math.min(60000, Math.max(0, Math.round(duration)))
  });
  if (error) console.error("rim-mcp.audit.write.failed", error.message);
}
async function executeTool(connection: Connection, name: string, rawArgs: unknown) {
  const spec = TOOL_SPECS.find(tool => tool.name === name);
  if (!spec) throw new Error("tool_not_found");
  const args = validateMcpToolArguments(spec, rawArgs) as Record<string, unknown>;
  const ownerId = connection.owner_user_id;
  if (name === "rim.identity.me") {
    const { data, error } = await db.from("profiles")
      .select("id,username,display_name,member_number,profile_visibility")
      .eq("id", ownerId).maybeSingle();
    if (error) throw new Error("profile_read_failed");
    return data || {};
  }
  if (name === "rim.conversations.list") {
    const limit = integerArg(args.limit, 20, 1, 50);
    const { data, error } = await db.from("conversation_members")
      .select("conversation_id,role,joined_at,conversations!inner(id,type,title,description,is_private,is_secret,e2e_mode,last_message_at,created_at)")
      .eq("user_id", ownerId)
      .eq("conversations.is_secret", false)
      .eq("conversations.e2e_mode", "off")
      .order("joined_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error("conversation_metadata_read_failed");
    return (data || []).map((row: any) => {
      const c = Array.isArray(row.conversations) ? row.conversations[0] : row.conversations;
      return c ? { id: c.id, type: c.type, title: c.title, description: c.description,
        is_private: c.is_private, role: row.role, joined_at: row.joined_at,
        last_message_at: c.last_message_at, created_at: c.created_at } : null;
    }).filter(Boolean);
  }
  if (name === "rim.conversations.messages") {
    const conversationId = args.conversation_id;
    if (typeof conversationId !== "string" || !UUID.test(conversationId)) throw new Error("invalid_arguments");
    const limit = integerArg(args.limit, 20, 1, 50);
    const membership = await db.from("conversation_members")
      .select("conversation_id")
      .eq("conversation_id", conversationId)
      .eq("user_id", ownerId)
      .maybeSingle();
    if (membership.error) throw new Error("conversation_access_check_failed");
    if (!membership.data) throw new Error("conversation_not_available");
    const conversation = await db.from("conversations")
      .select("id,is_secret,e2e_mode")
      .eq("id", conversationId)
      .maybeSingle();
    if (conversation.error) throw new Error("conversation_access_check_failed");
    if (!conversation.data || conversation.data.is_secret !== false || conversation.data.e2e_mode !== "off") {
      throw new Error("conversation_not_available");
    }
    const messages = await db.from("chat_messages")
      .select("id,sender_id,body,created_at,reply_to_message_id")
      .eq("conversation_id", conversationId)
      .is("encryption_version", null)
      .is("encrypted_payload", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (messages.error) throw new Error("conversation_message_read_failed");
    return (messages.data || []).reverse();
  }
  if (name === "rim.finance.accounts") {
    const { data, error } = await db.rpc("rim_mcp_list_financial_accounts", { p_user_id: ownerId });
    if (error) throw new Error("finance_read_failed");
    return data || [];
  }
  if (name === "rim.exchange.markets") {
    const { data, error } = await db.rpc("rim_mcp_list_exchange_markets");
    if (error) throw new Error("exchange_market_read_failed");
    return data || [];
  }
  if (name === "rim.exchange.order_book") {
    const marketId = args.market_id;
    if (typeof marketId !== "string" || !UUID.test(marketId)) throw new Error("invalid_arguments");
    const depth = integerArg(args.depth, 20, 1, 50);
    const { data, error } = await db.rpc("rim_mcp_get_order_book", { p_market_id: marketId, p_depth: depth });
    if (error) throw new Error(error.code === "P0002" ? "market_not_found" : "exchange_order_book_read_failed");
    return data || {};
  }
  if (name === "rim.exchange.my_orders") {
    const limit = integerArg(args.limit, 50, 1, 100);
    const { data, error } = await db.rpc("rim_mcp_my_orders", { p_user_id: ownerId, p_limit: limit });
    if (error) throw new Error("exchange_order_history_read_failed");
    return data || [];
  }
  throw new Error("tool_not_found");
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { status: 204, headers: baseHeaders });
  if (request.method !== "POST") return new Response(JSON.stringify({ error: "method_not_allowed" }), {
    status: 405, headers: { ...baseHeaders, Allow: "POST, OPTIONS" }
  });
  const protocolHeader = request.headers.get("mcp-protocol-version");
  if (protocolHeader && !SUPPORTED_PROTOCOLS.has(protocolHeader)) {
    return new Response(JSON.stringify({ error: "unsupported_mcp_protocol_version" }), { status: 400, headers: baseHeaders });
  }
  const protocolVersion = protocolHeader || "2025-03-26";
  const responseHeaders = { ...baseHeaders, "MCP-Protocol-Version": protocolVersion };
  const reply = (value: unknown, status = 200, extra: Record<string,string> = {}) =>
    new Response(JSON.stringify(value), { status, headers: { ...responseHeaders, ...extra } });
  let raw = "";
  try { raw = await request.text(); } catch { return reply({ error: "request_read_failed" }, 400); }
  if (encoder.encode(raw).length > 32768) return reply({ error: "request_too_large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return reply({ error: "invalid_json" }, 400); }
  if (!body || Array.isArray(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return reply(rpcError(body?.id, -32600, "Invalid JSON-RPC request"), 400);
  }
  const connection = await authenticate(request);
  if (!connection) return reply({ error: "unauthorized" }, 401, { "WWW-Authenticate": 'Bearer realm="RIM MCP"' });
  const rate = await db.rpc("rim_mcp_check_rate_limit", { p_connection_id: connection.id, p_limit: 60, p_window_seconds: 60 });
  if (rate.error) return reply({ error: "rate_limit_unavailable" }, 503);
  if (rate.data !== true) return reply({ error: "rate_limited" }, 429, { "Retry-After": "60" });
  await db.from("rim_mcp_connections").update({ last_used_at: new Date().toISOString() }).eq("id", connection.id);

  if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") return new Response(null, { status: 202, headers: responseHeaders });
  const id = body.id;
  const params = body.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};
  if (body.method === "initialize") {
    const requested = String(params.protocolVersion || protocolVersion);
    if (!SUPPORTED_PROTOCOLS.has(requested)) return reply(rpcError(id, -32602, "Unsupported protocol version"));
    return reply(rpcResult(id, {
      protocolVersion: requested,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "RIM MCP", version: "1.1.0" },
      instructions: "Read-only RIM tools. Ordinary message bodies are available only with the explicit messages:read scope and only for conversations the token owner belongs to. Secret conversations, E2E conversations and encrypted message rows are always excluded. Message sending, transfers, issuance and exchange order placement are not exposed."
    }), 200, { "MCP-Protocol-Version": requested });
  }
  if (body.method === "ping") return reply(rpcResult(id, {}));
  if (body.method === "tools/list") {
    const available = TOOL_SPECS.filter(tool => connection.scopes.includes(tool.scope)).map(tool => ({
      name: tool.name, description: tool.description, inputSchema: tool.inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
    }));
    return reply(rpcResult(id, { tools: available }));
  }
  if (body.method === "tools/call") {
    const name = String(params.name || "");
    const spec = TOOL_SPECS.find(tool => tool.name === name);
    if (!spec) return reply(rpcResult(id, toolResult({ error: "tool_not_found" }, true)));
    const started = performance.now();
    if (!connection.scopes.includes(spec.scope)) {
      await recordAudit(connection, body.method, name, "denied", performance.now() - started);
      return reply(rpcResult(id, toolResult({ error: "missing_scope", required_scope: spec.scope }, true)));
    }
    const args = params.arguments === undefined ? {} : params.arguments;
    try {
      const value = await executeTool(connection, name, args);
      await recordAudit(connection, body.method, name, "ok", performance.now() - started);
      return reply(rpcResult(id, toolResult(value)));
    } catch (error) {
      const message = error instanceof Error ? error.message : "tool_execution_failed";
      await recordAudit(connection, body.method, name, message === "invalid_arguments" || message === "missing_scope" ? "denied" : "error", performance.now() - started);
      return reply(rpcResult(id, toolResult({ error: message }, true)));
    }
  }
  if (body.id === undefined) return new Response(null, { status: 202, headers: responseHeaders });
  return reply(rpcError(id, -32601, "Method not found"));
});

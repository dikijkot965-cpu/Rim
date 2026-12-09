import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "Pragma": "no-cache"
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
const allowedScopes = new Set(["identity:read","conversations:metadata:read","messages:read","finance:read","exchange:read"]);
const encoder = new TextEncoder();
const digest = async (value: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
};
const newToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "rim_mcp_" + btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/g,"");
};
async function userFromRequest(request: Request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || token.length > 8192) return null;
  const { data, error } = await db.auth.getUser(token);
  return error ? null : data.user || null;
}
Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { status: 204, headers });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  let raw = "";
  try { raw = await request.text(); } catch { return json({ error: "request_read_failed" }, 400); }
  if (encoder.encode(raw).length > 8192) return json({ error: "request_too_large" }, 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
  const action = String(body?.action || "");
  try {
    if (action === "list") {
      const { data, error } = await db.from("rim_mcp_connections")
        .select("id,name,scopes,expires_at,last_used_at,revoked_at,created_at")
        .eq("owner_user_id", user.id).order("created_at", { ascending: false });
      if (error) throw new Error("mcp_connection_list_failed");
      return json({ connections: data || [] });
    }
    if (action === "create") {
      const name = String(body.name || "").trim();
      const scopes: string[] = Array.isArray(body.scopes) ? [...new Set<string>((body.scopes as unknown[]).map((value: unknown) => String(value)))] : [];
      const days = Number(body.expires_in_days ?? 90);
      if (name.length < 3 || name.length > 64 || scopes.length < 1 || scopes.length > 5 ||
          scopes.some(scope => !allowedScopes.has(scope)) || !Number.isInteger(days) || days < 1 || days > 365) {
        return json({ error: "invalid_connection_settings" }, 400);
      }
      const { count, error: countError } = await db.from("rim_mcp_connections")
        .select("id", { count: "exact", head: true }).eq("owner_user_id", user.id)
        .is("revoked_at", null).gt("expires_at", new Date().toISOString());
      if (countError) throw new Error("mcp_connection_quota_check_failed");
      if ((count || 0) >= 10) return json({ error: "connection_limit_reached" }, 429);
      const token = newToken();
      const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
      const inserted = await db.from("rim_mcp_connections").insert({
        owner_user_id: user.id, name, token_hash: await digest(token), scopes, expires_at: expiresAt
      }).select("id,name,scopes,expires_at,created_at").single();
      if (inserted.error) throw new Error("mcp_connection_create_failed");
      return json({
        connection: inserted.data, token,
        token_warning: "Токен показывается один раз. Сохраните его в защищённом месте; в базе хранится только SHA-256."
      }, 201);
    }
    if (action === "revoke") {
      const id = String(body.connection_id || "");
      const updated = await db.from("rim_mcp_connections").update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", id).eq("owner_user_id", user.id).is("revoked_at", null).select("id").maybeSingle();
      if (updated.error) throw new Error("mcp_connection_revoke_failed");
      if (!updated.data) return json({ error: "connection_not_found" }, 404);
      return json({ revoked: true });
    }
    if (action === "rotate") {
      const id = String(body.connection_id || "");
      const token = newToken();
      const updated = await db.from("rim_mcp_connections").update({
        token_hash: await digest(token), last_used_at: null, updated_at: new Date().toISOString()
      }).eq("id", id).eq("owner_user_id", user.id).is("revoked_at", null)
        .gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
      if (updated.error) throw new Error("mcp_connection_rotate_failed");
      if (!updated.data) return json({ error: "connection_not_found" }, 404);
      return json({ token, token_warning: "Предыдущий токен немедленно отозван. Новый токен показывается один раз." });
    }
    return json({ error: "unsupported_action" }, 400);
  } catch (error) {
    console.error("rim-mcp-manage", error instanceof Error ? error.message : "unknown");
    return json({ error: error instanceof Error ? error.message : "mcp_management_failed" }, 500);
  }
});

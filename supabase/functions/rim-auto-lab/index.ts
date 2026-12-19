import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const configuredOwner = Deno.env.get("RIM_OWNER_USER_ID") || "";
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
async function resolveOwnerId() {
  if (configuredOwner) return configuredOwner;
  const { data, error } = await db.from("app_user_roles").select("user_id").eq("role", "superadmin").limit(2);
  if (error || !Array.isArray(data) || data.length !== 1) return "";
  return String(data[0]?.user_id || "");
}
const TABLES = [
  ["profiles", "Профили"], ["conversations", "Переписки"], ["conversation_members", "Участники переписок"],
  ["chat_messages", "Сообщения"], ["channels", "Каналы"], ["channel_posts", "Публикации каналов"],
  ["channel_members", "Подписчики каналов"], ["feed_posts", "Лента"], ["rim_bots", "Платформа ботов"],
  ["rim_system_bot_registry", "Реестр Злыди"], ["rim_system_bot_installs", "Установки Злыди"],
  ["rim_zladen_user_profiles", "Профили Злыди"], ["rim_zladen_wallets", "Экономика Злыди"],
  ["rim_zladen_clans", "Кланы Злыди"], ["rim_zladen_clan_members", "Участники кланов"]
] as const;
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const started = Date.now();
  try {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "unauthorized" }, 401);
    const { data: auth, error: authError } = await db.auth.getUser(jwt);
    if (authError || !auth.user) return json({ error: "unauthorized" }, 401);
    const ownerId = await resolveOwnerId();
    if (!ownerId || auth.user.id !== ownerId) return json({ error: "owner_only" }, 403);
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > 2048) return json({ error: "request_too_large" }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
    if (body.action === "list") {
      const { data, error } = await db.from("rim_system_diagnostics_runs")
        .select("id,status,summary,checks,duration_ms,created_at")
        .order("created_at", { ascending: false }).limit(20);
      if (error) {
        console.error("auto_lab.history_failed", error.message);
        return json({ error: "diagnostic_history_failed" }, 500);
      }
      return json({ ok: true, result: { runs: Array.isArray(data) ? data : [] } });
    }
    if (body.action !== "run") return json({ error: "invalid_action" }, 400);
    const checks: Array<Record<string, unknown>> = [];
    for (const [table, label] of TABLES) {
      try {
        const { count, error } = await db.from(table).select("*", { count: "exact", head: true });
        checks.push({ key: table, label, status: error ? "error" : "ok", count: error ? null : Number(count || 0), detail: error ? String(error.message || "query_failed").slice(0, 160) : "Доступна" });
      } catch (error) {
        checks.push({ key: table, label, status: "error", count: null, detail: String(error instanceof Error ? error.message : error).slice(0, 160) });
      }
    }
    try {
      const { data, error } = await db.from("rim_system_bot_registry").select("bot_user_id,owner_id,is_active,username,display_name").eq("bot_key", "zladen").maybeSingle();
      if (error) throw error;
      checks.push({ key: "zladen_identity", label: "Идентичность Злыди", status: data?.bot_user_id && data?.is_active ? "ok" : "warning", detail: data?.bot_user_id ? `@${data.username || "?"} · ${data.display_name || "без имени"}` : "Бот ещё не создан или отключён" });
      if (data?.bot_user_id) {
        const { data: profile, error: profileError } = await db.from("profiles").select("id").eq("id", data.bot_user_id).maybeSingle();
        checks.push({ key: "zladen_profile", label: "Профиль Злыди", status: !profileError && !!profile ? "ok" : "error", detail: profileError ? String(profileError.message).slice(0, 160) : profile ? "Профиль существует" : "Профиль не найден" });
      }
    } catch (error) {
      checks.push({ key: "zladen_identity", label: "Идентичность Злыди", status: "error", detail: String(error instanceof Error ? error.message : error).slice(0, 160) });
    }
    const errors = checks.filter(x => x.status === "error").length;
    const warnings = checks.filter(x => x.status === "warning").length;
    const status = errors ? "error" : warnings ? "warning" : "ok";
    const duration = Math.max(0, Date.now() - started);
    const summary = { total: checks.length, passed: checks.filter(x => x.status === "ok").length, warnings, errors, duration_ms: duration, scope: "read-only; E2E excluded" };
    const saved = await db.from("rim_system_diagnostics_runs").insert({ initiated_by: auth.user.id, status, summary, checks, duration_ms: duration }).select("id,created_at").single();
    if (saved.error || !saved.data?.id) {
      console.error("auto_lab.persist_failed", saved.error?.message || "missing_persisted_run_id");
      return json({ error: "diagnostic_persist_failed" }, 500);
    }
    return json({ ok: true, result: { status, summary, checks, run_id: saved.data.id, created_at: saved.data.created_at, persisted: true } });
  } catch (error) {
    console.error("auto_lab.failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "diagnostics_failed" }, 500);
  }
});
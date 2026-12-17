import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });
const sha256 = async (value: string) => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};
const webhookSecret = async () => sha256(TELEGRAM_BOT_TOKEN + ":rim-telegram-channel-bridge:v1");

async function telegram(method: string, payload?: Record<string, unknown>) {
  if (!TELEGRAM_BOT_TOKEN) throw new Error("telegram_bot_token_missing");
  const response = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {})
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    const description = String(result?.description ?? "telegram_api_error").slice(0, 300);
    throw new Error("telegram_" + method + "_failed:" + description);
  }
  return result.result;
}

async function requireUser(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const jwt = auth.replace(/^Bearer\s+/i, "").trim();
  if (jwt.length < 20 || jwt.length > 8192) return null;
  const { data, error } = await db.auth.getUser(jwt);
  return error || !data.user ? null : data.user;
}

async function configureWebhook() {
  const me = await telegram("getMe");
  const url = SUPABASE_URL.replace(/\/+$/, "") + "/functions/v1/telegram-channel-bridge/webhook";
  const result = await telegram("setWebhook", {
    url,
    secret_token: await webhookSecret(),
    allowed_updates: ["channel_post", "edited_channel_post"],
    drop_pending_updates: false,
    max_connections: 20
  });
  return { configured: result === true, bot_username: me.username ?? null, webhook_url: url };
}

function getSourceLink(message: any) {
  const username = message?.chat?.username;
  if (username) return "https://t.me/" + username + "/" + message.message_id;
  const internalId = String(message?.chat?.id ?? "").replace(/^-100/, "");
  return internalId ? "https://t.me/c/" + internalId + "/" + message.message_id : null;
}

function telegramBody(message: any, includeSource: boolean) {
  const original = String(message?.text ?? message?.caption ?? "").trim();
  const link = getSourceLink(message);
  const mediaOnly = !original ? "[Публикация из Telegram]" : original;
  return includeSource && link ? mediaOnly + "\n\nИсточник: " + link : mediaOnly;
}

async function downloadTelegramPhoto(message: any, channelId: string) {
  const photos = Array.isArray(message?.photo) ? message.photo : [];
  if (!photos.length) return null;
  const photo = photos[photos.length - 1];
  if (!photo?.file_id) return null;
  const file = await telegram("getFile", { file_id: photo.file_id });
  const filePath = String(file?.file_path ?? "");
  if (!filePath || filePath.includes("..") || filePath.startsWith("/")) throw new Error("telegram_file_path_invalid");
  const response = await fetch("https://api.telegram.org/file/bot" + TELEGRAM_BOT_TOKEN + "/" + filePath);
  if (!response.ok) throw new Error("telegram_file_download_failed");
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > 18 * 1024 * 1024) throw new Error("telegram_media_too_large");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.byteLength > 18 * 1024 * 1024) throw new Error("telegram_media_too_large");
  const extension = filePath.toLowerCase().endsWith(".webp") ? "webp" : "jpg";
  const path = "channels/" + channelId + "/telegram/" + String(message.chat.id) + "/" + String(message.message_id) + "." + extension;
  const { error } = await db.storage.from("chat-files").upload(path, bytes, {
    contentType: extension === "webp" ? "image/webp" : "image/jpeg",
    upsert: true
  });
  if (error) throw new Error("telegram_media_storage_failed");
  return path;
}

async function publishMessage(bridge: any, message: any, edited: boolean) {
  const messageId = Number(message?.message_id);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error("telegram_message_id_invalid");

  const { data: channel, error: channelError } = await db
    .from("channels")
    .select("id,owner_id,e2e_mode")
    .eq("id", bridge.rim_channel_id)
    .maybeSingle();
  if (channelError || !channel || channel.owner_id !== bridge.owner_id) throw new Error("rim_channel_access_changed");
  if (channel.e2e_mode !== "off") throw new Error("e2e_channel_mirroring_forbidden");

  const { data: existing, error: existingError } = await db
    .from("rim_telegram_bridge_deliveries")
    .select("id,rim_post_id,status")
    .eq("bridge_id", bridge.id)
    .eq("telegram_message_id", messageId)
    .maybeSingle();
  if (existingError) throw new Error("delivery_lookup_failed");
  if (existing?.rim_post_id && !edited) return { duplicate: true };

  let imagePath: string | null = null;
  try {
    imagePath = await downloadTelegramPhoto(message, bridge.rim_channel_id);
  } catch (error) {
    console.error("telegram_bridge_media", error instanceof Error ? error.message : "unknown");
  }

  let body = telegramBody(message, bridge.include_source_link !== false);
  if (!imagePath && !message?.photo && (message?.video || message?.document || message?.audio || message?.voice || message?.animation)) {
    body += "\n\n[Вложение сохранено в исходной публикации Telegram; этот тип файла пока не отображается в ленте каналов RIM.]";
  }

  let postId = existing?.rim_post_id ?? null;
  if (postId && edited && bridge.sync_edits !== false) {
    const update = await db.from("channel_posts").update({
      body,
      ...(imagePath ? { image_path: imagePath } : {}),
      edited_at: new Date().toISOString()
    }).eq("id", postId).eq("channel_id", bridge.rim_channel_id).select("id").maybeSingle();
    if (update.error || !update.data) throw new Error("rim_post_edit_failed");
  } else if (!postId) {
    const insert = await db.from("channel_posts").insert({
      channel_id: bridge.rim_channel_id,
      author_id: bridge.owner_id,
      body,
      image_path: imagePath
    }).select("id").single();
    if (insert.error || !insert.data) throw new Error("rim_post_create_failed");
    postId = insert.data.id;
  } else {
    return { duplicate: true };
  }

  const deliveryPayload = {
    bridge_id: bridge.id,
    telegram_message_id: messageId,
    telegram_media_group_id: message.media_group_id ?? null,
    rim_post_id: postId,
    status: "published",
    last_error: null,
    updated_at: new Date().toISOString()
  };
  if (existing?.id) {
    const saved = await db.from("rim_telegram_bridge_deliveries").update(deliveryPayload).eq("id", existing.id);
    if (saved.error) throw new Error("delivery_state_update_failed");
  } else {
    const saved = await db.from("rim_telegram_bridge_deliveries").insert(deliveryPayload);
    if (saved.error && saved.error.code !== "23505") throw new Error("delivery_state_insert_failed");
  }
  return { duplicate: false, post_id: postId };
}

async function handleWebhook(req: Request) {
  if (!TELEGRAM_BOT_TOKEN) return json({ ok: false, error: "telegram_bot_token_missing" }, 503);
  const supplied = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!supplied || supplied !== await webhookSecret()) return json({ ok: false }, 401);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > 1024 * 1024) return json({ ok: false, error: "request_too_large" }, 413);
  let update: any;
  try { update = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }

  const message = update.channel_post ?? update.edited_channel_post;
  if (!message?.chat?.id || !message?.message_id) return json({ ok: true, ignored: true });
  const chatId = Number(message.chat.id);
  if (!Number.isSafeInteger(chatId) || message.chat.type !== "channel") return json({ ok: true, ignored: true });

  const { data: bridges, error } = await db
    .from("rim_telegram_channel_bridges")
    .select("id,owner_id,rim_channel_id,include_source_link,sync_edits,is_active")
    .eq("telegram_chat_id", chatId)
    .eq("is_active", true);
  if (error) {
    console.error("telegram_bridge_lookup_failed");
    return json({ ok: false }, 500);
  }
  if (!bridges?.length) return json({ ok: true, ignored: true });

  for (const bridge of bridges) {
    try {
      await publishMessage(bridge, message, Boolean(update.edited_channel_post));
    } catch (error) {
      const safeMessage = (error instanceof Error ? error.message : "delivery_failed").slice(0, 1000);
      console.error("telegram_bridge_delivery", safeMessage);
      await db.from("rim_telegram_bridge_deliveries").upsert({
        bridge_id: bridge.id,
        telegram_message_id: Number(message.message_id),
        telegram_media_group_id: message.media_group_id ?? null,
        status: "failed",
        last_error: safeMessage,
        updated_at: new Date().toISOString()
      }, { onConflict: "bridge_id,telegram_message_id" });
    }
  }
  return json({ ok: true });
}

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.pathname.endsWith("/health")) {
    return json({
      ok: Boolean(SUPABASE_URL && SERVICE_ROLE_KEY),
      telegram_token_configured: Boolean(TELEGRAM_BOT_TOKEN),
      endpoint: "telegram-channel-bridge"
    });
  }
  if (req.method === "POST" && url.pathname.endsWith("/webhook")) return handleWebhook(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const user = await requireUser(req);
  if (!user) return json({ error: "unauthorized" }, 401);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > 16 * 1024) return json({ error: "request_too_large" }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
  const action = String(body.action ?? "");

  try {
    if (action === "list") {
      const { data, error } = await db.from("rim_telegram_channel_bridges")
        .select("id,telegram_chat_id,telegram_username,telegram_title,rim_channel_id,is_active,sync_edits,include_source_link,created_at")
        .eq("owner_id", user.id).order("created_at", { ascending: false });
      if (error) throw new Error("bridge_list_failed");
      return json({ bridges: data ?? [] });
    }

    if (action === "create") {
      const chatId = Number(body.telegram_chat_id);
      const channelId = String(body.rim_channel_id ?? "");
      if (!Number.isSafeInteger(chatId) || chatId === 0 || !/^[0-9a-f-]{36}$/i.test(channelId)) {
        return json({ error: "invalid_telegram_chat_or_rim_channel" }, 400);
      }
      const { data: channel, error: channelError } = await db.from("channels")
        .select("id,owner_id,title,e2e_mode").eq("id", channelId).maybeSingle();
      if (channelError || !channel || channel.owner_id !== user.id) return json({ error: "rim_channel_not_owned" }, 403);
      if (channel.e2e_mode !== "off") return json({ error: "e2e_channels_cannot_be_mirrored" }, 409);

      const me = await telegram("getMe");
      const chat = await telegram("getChat", { chat_id: chatId });
      if (Number(chat.id) !== chatId || chat.type !== "channel") return json({ error: "telegram_source_must_be_a_channel" }, 400);
      const member = await telegram("getChatMember", { chat_id: chatId, user_id: me.id });
      if (!["administrator", "creator"].includes(String(member.status))) {
        return json({ error: "telegram_bot_must_be_channel_admin" }, 409);
      }

      const { data: inserted, error: insertError } = await db.from("rim_telegram_channel_bridges").upsert({
        owner_id: user.id,
        telegram_chat_id: chatId,
        telegram_username: chat.username ?? null,
        telegram_title: String(chat.title ?? "").slice(0, 255),
        rim_channel_id: channelId,
        is_active: true,
        sync_edits: body.sync_edits !== false,
        include_source_link: body.include_source_link !== false,
        updated_at: new Date().toISOString()
      }, { onConflict: "telegram_chat_id,rim_channel_id" })
        .select("id,telegram_chat_id,telegram_username,telegram_title,rim_channel_id,is_active,sync_edits,include_source_link")
        .single();
      if (insertError || !inserted) throw new Error("bridge_mapping_save_failed");
      const webhook = await configureWebhook();
      return json({ bridge: inserted, webhook }, 201);
    }

    if (action === "set_active") {
      const id = String(body.bridge_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || typeof body.is_active !== "boolean") return json({ error: "invalid_bridge_state" }, 400);
      const { data, error } = await db.from("rim_telegram_channel_bridges")
        .update({ is_active: body.is_active, updated_at: new Date().toISOString() })
        .eq("id", id).eq("owner_id", user.id)
        .select("id,is_active").maybeSingle();
      if (error || !data) return json({ error: "bridge_not_found" }, 404);
      return json({ bridge: data });
    }

    if (action === "delete") {
      const id = String(body.bridge_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "invalid_bridge_id" }, 400);
      const { data, error } = await db.from("rim_telegram_channel_bridges")
        .delete().eq("id", id).eq("owner_id", user.id).select("id").maybeSingle();
      if (error || !data) return json({ error: "bridge_not_found" }, 404);
      return json({ deleted: true });
    }

    if (action === "setup_webhook") return json(await configureWebhook());
    if (action === "get_bot") {
      const me = await telegram("getMe");
      return json({ bot: { id: me.id, username: me.username, first_name: me.first_name } });
    }
    return json({ error: "unsupported_action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "bridge_operation_failed";
    console.error("telegram_channel_bridge_admin", message.slice(0, 300));
    return json({ error: message.slice(0, 300) }, 500);
  }
});

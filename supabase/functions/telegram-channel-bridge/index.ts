import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false }
});

const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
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

const MAX_TELEGRAM_FILE_BYTES = 20 * 1024 * 1024;
const ALLOWED_MEDIA_MIME_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/webm", "video/quicktime",
  "audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/wav", "audio/webm",
  "application/pdf", "text/plain", "application/zip", "application/x-zip-compressed",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/octet-stream"
]);
const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg",
  wav: "audio/wav", pdf: "application/pdf", zip: "application/zip", tgs: "application/octet-stream"
};

function safeMediaExtension(filePath: string, mimeType: string, kind: string) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(filePath);
  if (match) return match[1].toLowerCase();
  const entry = Object.entries(MIME_BY_EXTENSION).find(([, mime]) => mime === mimeType);
  if (entry) return entry[0];
  if (kind === "photo") return "jpg";
  if (kind === "sticker") return "webp";
  return "bin";
}

function collectTelegramMedia(message: any) {
  const result: any[] = [];
  const seen = new Set<string>();
  const add = (file: any, kind: string, defaults: Record<string, unknown> = {}) => {
    const fileId = String(file?.file_id ?? "");
    if (!fileId || seen.has(fileId)) return;
    seen.add(fileId);
    result.push({
      file_id: fileId,
      file_unique_id: String(file?.file_unique_id ?? ""),
      kind,
      mime_type: String(file?.mime_type ?? defaults.mime_type ?? ""),
      file_name: String(file?.file_name ?? defaults.file_name ?? ""),
      width: Number(file?.width ?? defaults.width ?? 0) || null,
      height: Number(file?.height ?? defaults.height ?? 0) || null,
      duration: Number(file?.duration ?? defaults.duration ?? 0) || null,
      emoji: String(defaults.emoji ?? ""),
      is_animated: defaults.is_animated === true,
      is_video: defaults.is_video === true
    });
  };

  if (Array.isArray(message?.photo) && message.photo.length) {
    add(message.photo[message.photo.length - 1], "photo", { mime_type: "image/jpeg", file_name: "photo.jpg" });
  }
  if (message?.video) add(message.video, "video", { mime_type: "video/mp4" });
  if (message?.animation) add(message.animation, "animation", { mime_type: "video/mp4", is_animated: true });
  if (message?.sticker) {
    const sticker = message.sticker;
    const stickerMime = sticker.is_video ? "video/webm" : sticker.is_animated ? "application/octet-stream" : "image/webp";
    add(sticker, "sticker", {
      mime_type: stickerMime,
      file_name: sticker.is_video ? "sticker.webm" : sticker.is_animated ? "sticker.tgs" : "sticker.webp",
      emoji: sticker.emoji ?? "",
      is_animated: sticker.is_animated === true,
      is_video: sticker.is_video === true,
      width: sticker.width,
      height: sticker.height
    });
  }
  if (message?.video_note) add(message.video_note, "video_note", { mime_type: "video/mp4", file_name: "video-note.mp4" });
  if (message?.voice) add(message.voice, "voice", { mime_type: message.voice.mime_type ?? "audio/ogg", file_name: "voice.ogg" });
  if (message?.audio) add(message.audio, "audio", { mime_type: message.audio.mime_type ?? "audio/mpeg" });
  if (message?.document) add(message.document, "document", { mime_type: message.document.mime_type ?? "application/octet-stream" });
  if (message?.live_photo) {
    const live = message.live_photo;
    if (live.photo && Array.isArray(live.photo)) add(live.photo[live.photo.length - 1], "live_photo", { mime_type: "image/jpeg" });
    if (live.video) add(live.video, "live_photo", { mime_type: "video/mp4", file_name: "live-photo.mp4" });
  }
  const paidMedia = Array.isArray(message?.paid_media?.media) ? message.paid_media.media : [];
  for (const item of paidMedia) {
    if (item?.photo?.length) add(item.photo[item.photo.length - 1], "photo", { mime_type: "image/jpeg" });
    if (item?.video) add(item.video, "video", { mime_type: "video/mp4" });
  }
  return result;
}

async function readBoundedResponse(response: Response) {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_TELEGRAM_FILE_BYTES) {
    throw new Error("telegram_media_too_large");
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.byteLength > MAX_TELEGRAM_FILE_BYTES) throw new Error("telegram_media_size_invalid");
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_TELEGRAM_FILE_BYTES) {
        await reader.cancel();
        throw new Error("telegram_media_too_large");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!total) throw new Error("telegram_media_empty");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function downloadTelegramMedia(descriptor: any, channelId: string, message: any, index: number) {
  const file = await telegram("getFile", { file_id: descriptor.file_id });
  const filePath = String(file?.file_path ?? "");
  if (!filePath || filePath.includes("..") || filePath.startsWith("/") || filePath.includes("\\")) {
    throw new Error("telegram_file_path_invalid");
  }
  const fileSize = Number(file?.file_size ?? 0);
  if (Number.isFinite(fileSize) && fileSize > MAX_TELEGRAM_FILE_BYTES) throw new Error("telegram_media_too_large");
  const response = await fetch("https://api.telegram.org/file/bot" + TELEGRAM_BOT_TOKEN + "/" + filePath);
  if (!response.ok) throw new Error("telegram_file_download_failed");
  const bytes = await readBoundedResponse(response);
  const extension = safeMediaExtension(filePath, descriptor.mime_type, descriptor.kind);
  const requestedMime = String(descriptor.mime_type || MIME_BY_EXTENSION[extension] || "application/octet-stream").toLowerCase();
  const contentType = ALLOWED_MEDIA_MIME_TYPES.has(requestedMime) ? requestedMime : "application/octet-stream";
  const path = "channels/" + channelId + "/telegram/" + String(message.chat.id) + "/" +
    String(message.message_id) + "/" + String(index) + "." + extension;
  const { error } = await db.storage.from("chat-files").upload(path, bytes, {
    contentType,
    upsert: true,
    cacheControl: "3600"
  });
  if (error) throw new Error("telegram_media_storage_failed");

  const fallbackName = descriptor.kind + "-" + String(message.message_id) + "." + extension;
  const fileName = String(descriptor.file_name || fallbackName)
    .replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 180);
  return {
    kind: descriptor.kind,
    path,
    mime_type: contentType,
    file_name: fileName,
    file_size: bytes.byteLength,
    width: descriptor.width,
    height: descriptor.height,
    duration: descriptor.duration,
    emoji: descriptor.emoji || null,
    is_animated: descriptor.is_animated === true,
    is_video: descriptor.is_video === true
  };
}

function telegramBody(message: any, includeSource: boolean) {
  const original = String(message?.text ?? message?.caption ?? "").trim();
  const lines = [original || "[Публикация из Telegram]"];
  if (message?.poll) {
    lines.push("Опрос: " + String(message.poll.question ?? ""));
    for (const option of (message.poll.options ?? [])) lines.push("• " + String(option.text ?? ""));
  }
  if (message?.location) {
    const latitude = Number(message.location.latitude);
    const longitude = Number(message.location.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      lines.push("Местоположение: https://maps.google.com/?q=" + latitude + "," + longitude);
    }
  }
  if (message?.venue) {
    lines.push("Место: " + String(message.venue.title ?? "") + " — " + String(message.venue.address ?? ""));
  }
  if (message?.contact) {
    lines.push("Контакт: " + [message.contact.first_name, message.contact.last_name].filter(Boolean).join(" ") +
      (message.contact.phone_number ? " · " + String(message.contact.phone_number) : ""));
  }
  if (message?.dice) lines.push("🎲 " + String(message.dice.emoji ?? "🎲") + " " + String(message.dice.value ?? ""));
  const link = getSourceLink(message);
  if (includeSource && link) lines.push("Источник: " + link);
  return lines.join("\n\n").slice(0, 11000);
}

async function publishMessage(bridge: any, message: any, edited: boolean) {
  const messageId = Number(message?.message_id);
  if (!Number.isSafeInteger(messageId) || messageId <= 0) throw new Error("telegram_message_id_invalid");

  const { data: existingDelivery, error: existingError } = await db
    .from("rim_telegram_bridge_deliveries")
    .select("status,rim_post_id")
    .eq("bridge_id", bridge.id)
    .eq("telegram_message_id", messageId)
    .maybeSingle();
  if (existingError) throw new Error("telegram_delivery_lookup_failed");
  if (existingDelivery?.status === "published" && !edited) {
    return { duplicate: true, post_id: existingDelivery.rim_post_id };
  }

  const descriptors = collectTelegramMedia(message);
  if (descriptors.length > 10) throw new Error("telegram_media_item_limit_exceeded");
  const mediaItems: any[] = [];
  for (let index = 0; index < descriptors.length; index += 1) {
    mediaItems.push(await downloadTelegramMedia(descriptors[index], bridge.rim_channel_id, message, index));
  }
  const imageItem = mediaItems.find(item =>
    item.kind === "photo" || (item.kind === "sticker" && item.mime_type.startsWith("image/"))
  );
  const body = telegramBody(message, bridge.include_source_link !== false);
  const { data: postId, error } = await db.rpc("rim_telegram_bridge_publish_post", {
    p_bridge_id: bridge.id,
    p_telegram_message_id: messageId,
    p_body: body,
    p_image_path: imageItem?.path ?? null,
    p_is_edit: edited && bridge.sync_edits !== false,
    p_media_group_id: message.media_group_id ?? null,
    p_media_items: mediaItems
  });
  if (error || !postId) throw new Error("rim_atomic_publish_failed");
  return { duplicate: false, post_id: postId, media_count: mediaItems.length };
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

  let hadFailure = false;
  for (const bridge of bridges) {
    const isEdit = Boolean(update.edited_channel_post);
    if (isEdit && bridge.sync_edits === false) continue;
    try {
      await publishMessage(bridge, message, isEdit);
    } catch (error) {
      hadFailure = true;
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
  return hadFailure ? json({ ok: false, error: "delivery_failed" }, 500) : json({ ok: true });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: HEADERS });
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
      const rawChatId = String(body.telegram_chat_id ?? "").trim();
      const numericChatId = /^-?[0-9]+$/.test(rawChatId) ? Number(rawChatId) : null;
      const chatLookup: number | string = numericChatId ?? rawChatId;
      const channelId = String(body.rim_channel_id ?? "");
      const validNumericId = numericChatId !== null && Number.isSafeInteger(numericChatId) && numericChatId !== 0;
      const validUsername = /^@[A-Za-z0-9_]{5,32}$/.test(rawChatId);
      if ((!validNumericId && !validUsername) || !/^[0-9a-f-]{36}$/i.test(channelId)) {
        return json({ error: "invalid_telegram_chat_or_rim_channel" }, 400);
      }
      const { data: channel, error: channelError } = await db.from("channels")
        .select("id,owner_id,title,e2e_mode").eq("id", channelId).maybeSingle();
      if (channelError || !channel || channel.owner_id !== user.id) return json({ error: "rim_channel_not_owned" }, 403);
      if (channel.e2e_mode !== "off") return json({ error: "e2e_channels_cannot_be_mirrored" }, 409);

      const me = await telegram("getMe");
      const chat = await telegram("getChat", { chat_id: chatLookup });
      const chatId = Number(chat.id);
      if (!Number.isSafeInteger(chatId) || chatId === 0 || (validNumericId && chatId !== numericChatId) || chat.type !== "channel") {
        return json({ error: "telegram_source_must_be_a_channel" }, 400);
      }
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

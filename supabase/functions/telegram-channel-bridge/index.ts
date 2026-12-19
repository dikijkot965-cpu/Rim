import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import {
  MAX_TELEGRAM_FILE_BYTES,
  MAX_PRIVATE_TELEGRAM_IMAGE_BYTES,
  collectPrivateTelegramImage,
  privateImageExtension,
  privateImageRejectionMessage,
  sniffPrivateImageMime,
  isAllowedMediaMimeType,
  collectTelegramMedia,
  mimeTypeForExtension,
  readBoundedRequest,
  readBoundedResponse,
  safeMediaExtension,
  telegramBody
} from "./telegram-media.js";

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
  let response: Response;
  try {
    response = await fetch("https://api.telegram.org/bot" + TELEGRAM_BOT_TOKEN + "/" + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
      signal: AbortSignal.timeout(8000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new Error((timedOut ? "telegram_request_timeout:" : "telegram_network_unreachable:") + method);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    const retryAfter = Number(result?.parameters?.retry_after ?? 0);
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      throw new Error("telegram_rate_limited:" + method + ":" + Math.min(retryAfter, 3600));
    }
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
  const current = await telegram("getWebhookInfo");
  const alreadyConfigured = String(current?.url ?? "") === url;
  let configured = alreadyConfigured;
  if (!alreadyConfigured) {
    const result = await telegram("setWebhook", {
      url,
      secret_token: await webhookSecret(),
      allowed_updates: ["message", "channel_post", "edited_channel_post"],
      drop_pending_updates: false,
      max_connections: 20
    });
    configured = result === true;
    await telegram("setMyCommands", {
      commands: [
        { command: "start", description: "Подключить Telegram к RIM" },
        { command: "help", description: "Показать справку" },
        { command: "chats", description: "Список доступных бесед" },
        { command: "use", description: "Выбрать беседу по номеру" },
        { command: "last", description: "Последние сообщения выбранной беседы" },
        { command: "notify_on", description: "Включить уведомления RIM" },
        { command: "notify_off", description: "Выключить уведомления RIM" },
        { command: "stop", description: "Отключить Telegram-бота" }
      ]
    });
  }
  return { configured, already_configured: alreadyConfigured, bot_username: me.username ?? null, webhook_url: url };
}

async function downloadTelegramMedia(descriptor: any, channelId: string, message: any, index: number) {
  const file = await telegram("getFile", { file_id: descriptor.file_id });
  const filePath = String(file?.file_path ?? "");
  if (!filePath || filePath.includes("..") || filePath.startsWith("/") || filePath.includes("\\")) {
    throw new Error("telegram_file_path_invalid");
  }
  const fileSize = Number(file?.file_size ?? 0);
  if (Number.isFinite(fileSize) && fileSize > MAX_TELEGRAM_FILE_BYTES) throw new Error("telegram_media_too_large");
  const response = await fetch("https://api.telegram.org/file/bot" + TELEGRAM_BOT_TOKEN + "/" + filePath, {
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("telegram_file_download_failed");
  const bytes = await readBoundedResponse(response);
  const extension = safeMediaExtension(filePath, descriptor.mime_type, descriptor.kind);
  const requestedMime = String(descriptor.mime_type || mimeTypeForExtension(extension) || "application/octet-stream").toLowerCase();
  const contentType = isAllowedMediaMimeType(requestedMime) ? requestedMime : "application/octet-stream";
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


async function downloadPrivateTelegramImage(descriptor: any, userId: string, conversationId: string, updateId: number) {
  const file = await telegram("getFile", { file_id: descriptor.file_id });
  const filePath = String(file?.file_path ?? "");
  if (!filePath || filePath.includes("..") || filePath.startsWith("/") || filePath.includes("\\")) {
    throw new Error("telegram_file_path_invalid");
  }
  const fileSize = Number(file?.file_size ?? descriptor.file_size ?? 0);
  if (Number.isFinite(fileSize) && fileSize > MAX_PRIVATE_TELEGRAM_IMAGE_BYTES) {
    throw new Error("telegram_private_image_too_large");
  }
  const response = await fetch("https://api.telegram.org/file/bot" + TELEGRAM_BOT_TOKEN + "/" + filePath, {
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error("telegram_file_download_failed");
  const bytes = await readBoundedResponse(response, MAX_PRIVATE_TELEGRAM_IMAGE_BYTES);
  const detectedMime = sniffPrivateImageMime(bytes);
  if (!detectedMime || detectedMime !== descriptor.mime_type) {
    throw new Error("telegram_private_image_type_mismatch");
  }
  const extension = privateImageExtension(detectedMime);
  if (!extension) throw new Error("telegram_private_image_type_unsupported");
  const path = userId + "/" + conversationId + "/telegram/" + String(updateId) + "." + extension;
  const { error } = await db.storage.from("chat-files").upload(path, bytes, {
    contentType: detectedMime,
    upsert: true,
    cacheControl: "3600"
  });
  if (error) throw new Error("telegram_private_image_storage_failed");
  return path;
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


async function replyToTelegram(chatId: number, text: string) {
  await telegram("sendMessage", { chat_id: chatId, text: text.slice(0, 4096), disable_web_page_preview: true });
}

async function handlePrivateBotMessage(message: any, updateId: number) {
  const chatId = Number(message?.chat?.id);
  const telegramUserId = Number(message?.from?.id);
  if (!Number.isSafeInteger(chatId) || !Number.isSafeInteger(telegramUserId) ||
      message?.from?.is_bot === true || chatId !== telegramUserId) {
    return json({ ok: true, ignored: true });
  }
  const text = String(message?.text ?? message?.caption ?? "").trim();
  const privateImage = collectPrivateTelegramImage(message);
  const hasAnyMedia = Boolean(
    message?.photo?.length || message?.video || message?.animation || message?.sticker ||
    message?.video_note || message?.voice || message?.audio || message?.document ||
    message?.live_photo || message?.paid_media
  );
  const command = hasAnyMedia ? "" : text.split(/\s+/, 1)[0].toLowerCase().split("@")[0];
  if (command === "/start" || command === "/help") {
    const { data: identity, error: identityError } = await db.from("rim_auth_identities")
      .select("user_id,status").eq("provider", "telegram")
      .eq("provider_subject", String(telegramUserId)).maybeSingle();
    if (identityError) throw new Error("telegram_identity_lookup_failed");
    if (identity?.status !== "active" || !identity.user_id) {
      await replyToTelegram(chatId, "Чтобы подключить бота, войдите в существующий аккаунт RIM, откройте Настройки → Telegram и привяжите этот Telegram-аккаунт. Затем вернитесь сюда и отправьте /start.");
      return json({ ok: true });
    }
    const { data: existing, error: existingError } = await db.from("rim_telegram_user_links")
      .select("user_id").eq("telegram_user_id", telegramUserId).maybeSingle();
    if (existingError) throw new Error("telegram_link_lookup_failed");
    if (existing?.user_id && existing.user_id !== identity.user_id) {
      await replyToTelegram(chatId, "Этот Telegram уже связан с другим профилем RIM. Автоматически менять привязку нельзя.");
      return json({ ok: true });
    }
    const { error: linkError } = await db.from("rim_telegram_user_links").upsert({
      telegram_user_id: telegramUserId, telegram_chat_id: chatId, user_id: identity.user_id,
      is_active: true, last_seen_at: new Date().toISOString()
    }, { onConflict: "telegram_user_id" });
    if (linkError) throw new Error("telegram_bot_link_failed");
    await replyToTelegram(chatId, "Telegram подключён к RIM. Команды:\n/chats — список бесед\n/use 1 — выбрать беседу\n/last [N] — последние сообщения выбранной беседы\n/notify_on — включить уведомления\n/notify_off — выключить уведомления\n/stop — отключить бота\n\nПосле выбора беседы отправляйте текст или изображения JPG, PNG, WEBP и GIF размером до 5 МБ — они появятся в RIM от вашего имени. E2E и секретные чаты недоступны через Telegram.");
    return json({ ok: true });
  }

  const { data: link, error: linkError } = await db.from("rim_telegram_user_links")
    .select("user_id,is_active,selected_conversation_id").eq("telegram_user_id", telegramUserId).maybeSingle();
  if (linkError) throw new Error("telegram_bot_link_lookup_failed");
  if (!link?.is_active) {
    await replyToTelegram(chatId, "Бот ещё не подключён. Выполните /start и следуйте инструкции.");
    return json({ ok: true });
  }
  await db.from("rim_telegram_user_links").update({ last_seen_at: new Date().toISOString() })
    .eq("telegram_user_id", telegramUserId);

  if (command === "/stop") {
    const { error } = await db.from("rim_telegram_user_links").update({
      is_active: false, notifications_enabled: false, selected_conversation_id: null
    }).eq("telegram_user_id", telegramUserId);
    if (error) throw new Error("telegram_bot_unlink_failed");
    const { error: clearError } = await db.from("rim_telegram_notification_outbox")
      .delete().eq("user_id", link.user_id).in("status", ["pending", "processing"]);
    if (clearError) throw new Error("telegram_bot_notification_cleanup_failed");
    await replyToTelegram(chatId, "Бот отключён. В RIM ваш аккаунт и история сообщений не удаляются. Для повторного подключения отправьте /start.");
    return json({ ok: true });
  }

  if (command === "/chats") {
    const { data: chats, error } = await db.rpc("rim_telegram_bot_list_chats", { p_telegram_user_id: telegramUserId });
    if (error) throw new Error("telegram_bot_chats_failed");
    if (!Array.isArray(chats) || chats.length === 0) {
      await replyToTelegram(chatId, "Не найдено доступных бесед. Создайте беседу в RIM или проверьте, что она не использует E2E.");
      return json({ ok: true });
    }
    const lines = chats.map((item: any, index: number) =>
      `/use ${index + 1} — ${String(item.title || "Беседа").slice(0, 100)}${item.is_selected ? " ✓" : ""}`
    );
    await replyToTelegram(chatId, "Ваши беседы RIM (E2E-чаты скрыты):\n" + lines.join("\n"));
    return json({ ok: true });
  }

  if (command === "/use") {
    const match = text.match(/^\/use\s+(\d{1,2})$/i);
    if (!match) {
      await replyToTelegram(chatId, "Формат: /use 1. Сначала получите список командой /chats.");
      return json({ ok: true });
    }
    const { data: chats, error: listError } = await db.rpc("rim_telegram_bot_list_chats", { p_telegram_user_id: telegramUserId });
    if (listError) throw new Error("telegram_bot_chats_failed");
    const selected = chats?.[Number(match[1]) - 1];
    if (!selected?.conversation_id) {
      await replyToTelegram(chatId, "Такого номера нет. Обновите список командой /chats.");
      return json({ ok: true });
    }
    const { data: changed, error } = await db.rpc("rim_telegram_bot_select_chat", {
      p_telegram_user_id: telegramUserId, p_conversation_id: selected.conversation_id
    });
    if (error || changed !== true) throw new Error("telegram_bot_select_chat_failed");
    await replyToTelegram(chatId, "Выбрана беседа: " + String(selected.title || "RIM").slice(0, 120) + ". Теперь отправляйте текст или изображения JPG, PNG, WEBP и GIF до 5 МБ.");
    return json({ ok: true });
  }

  if (command === "/notify_on" || command === "/notify_off") {
    const enabled = command === "/notify_on";
    const { data: changed, error } = await db.rpc("rim_telegram_bot_set_notifications", {
      p_telegram_user_id: telegramUserId,
      p_enabled: enabled
    });
    if (error) throw new Error("telegram_notification_preference_failed");
    if (changed !== true) {
      await replyToTelegram(chatId, "Не удалось изменить настройку. Проверьте привязку Telegram и повторите /start.");
      return json({ ok: true });
    }
    await replyToTelegram(chatId, enabled
      ? "Уведомления RIM включены. Новые сообщения из обычных бесед будут приходить сюда."
      : "Уведомления RIM выключены. Отправка сообщений из Telegram в RIM продолжит работать.");
    return json({ ok: true });
  }

  if (command === "/last") {
    const match = text.match(/^\/last(?:\s+(\d{1,2}))?$/i);
    if (!match) {
      await replyToTelegram(chatId, "Формат: /last или /last 15 (от 1 до 20 сообщений).");
      return json({ ok: true });
    }
    const limit = Math.min(20, Math.max(1, Number(match[1] || 10)));
    const { data: rows, error } = await db.rpc("rim_telegram_bot_read_messages_with_media", {
      p_telegram_user_id: telegramUserId,
      p_limit: limit
    });
    if (error) throw new Error("telegram_bot_history_failed");
    if (!Array.isArray(rows) || rows.length === 0) {
      await replyToTelegram(chatId, "В выбранной беседе пока нет доступной истории. Выберите беседу командой /chats и /use.");
      return json({ ok: true });
    }
    const ordered = rows.slice().reverse();
    let chunk = "Последние сообщения RIM (E2E и секретные чаты исключены):\n\n";
    for (const row of ordered) {
      const sender = String(row.sender_name || "Пользователь RIM").slice(0, 80);
      const body = String(row.body || "").slice(0, 1200);
      const when = row.created_at ? new Date(row.created_at).toLocaleString("ru-RU") : "";
      const heading = sender + (when ? " · " + when : "");
      if (row.image_path) {
        if (chunk.trim()) {
          await replyToTelegram(chatId, chunk.trim());
          chunk = "";
        }
        const { data: signed, error: signedError } = await db.storage.from("chat-files").createSignedUrl(String(row.image_path), 120);
        if (signedError || !signed?.signedUrl) {
          const unavailable = heading + "\n[Изображение недоступно]\n\n";
          if (chunk.length + unavailable.length > 3800) {
            await replyToTelegram(chatId, chunk.trim());
            chunk = "";
          }
          chunk += unavailable;
          continue;
        }
        const mediaText = heading + (body ? "\n" + body : "");
        const isGif = String(row.image_path).toLowerCase().endsWith(".gif");
        try {
          await telegram(isGif ? "sendAnimation" : "sendPhoto", {
            chat_id: chatId,
            [isGif ? "animation" : "photo"]: signed.signedUrl,
            caption: mediaText.slice(0, 1024)
          });
          if (mediaText.length > 1024) {
            await replyToTelegram(chatId, mediaText.slice(1024, 4096));
          }
        } catch {
          await replyToTelegram(chatId, heading + "\n[Не удалось загрузить изображение]");
        }
        continue;
      }
      const displayBody = body || (row.has_attachment ? "[Вложение]" : "[Пустое сообщение]");
      const block = heading + "\n" + displayBody + "\n\n";
      if (chunk.length + block.length > 3800) {
        await replyToTelegram(chatId, chunk.trim());
        chunk = "";
      }
      chunk += block;
    }
    if (chunk.trim()) await replyToTelegram(chatId, chunk.trim());
    return json({ ok: true, count: rows.length });
  }

  if (text.startsWith("/")) {
    await replyToTelegram(chatId, "Неизвестная команда. Доступно: /chats, /use, /last, /notify_on, /notify_off, /stop, /help.");
    return json({ ok: true });
  }
  if (hasAnyMedia && !privateImage) {
    await replyToTelegram(chatId, "Бот принимает фотографии и изображения-документы JPG, PNG, WEBP или GIF размером до 5 МБ. Видео, аудио, стикеры и остальные файлы пока не пересылаются.");
    return json({ ok: true, ignored_media: true });
  }

  if (!Number.isSafeInteger(updateId) || updateId <= 0) throw new Error("telegram_update_id_invalid");
  if (privateImage) {
    const conversationId = String(link.selected_conversation_id || "");
    if (!conversationId) {
      await replyToTelegram(chatId, "Сначала выберите беседу: отправьте /chats, затем /use 1.");
      return json({ ok: true });
    }
    let imagePath: string | null = null;
    let messagePersisted = false;
    try {
      imagePath = await downloadPrivateTelegramImage(privateImage, String(link.user_id), conversationId, updateId);
      const { data: messageId, error } = await db.rpc("rim_telegram_bot_send_photo", {
        p_telegram_user_id: telegramUserId,
        p_update_id: updateId,
        p_text: text,
        p_image_path: imagePath
      });
      if (error || !messageId) {
        const reason = String(error?.message || "");
        if (reason.includes("no_selected_conversation")) {
          await db.storage.from("chat-files").remove([imagePath]);
          await replyToTelegram(chatId, "Сначала выберите беседу: отправьте /chats, затем /use 1.");
          return json({ ok: true });
        }
        if (reason.includes("e2e_conversation_not_supported")) {
          await db.storage.from("chat-files").remove([imagePath]);
          await replyToTelegram(chatId, "Эта беседа защищена E2E и недоступна через Telegram-бота. Откройте её непосредственно в RIM.");
          return json({ ok: true });
        }
        if (reason.includes("telegram_photo_path_invalid") || reason.includes("conversation_membership_required")) {
          await db.storage.from("chat-files").remove([imagePath]);
          await replyToTelegram(chatId, "Выбранная беседа изменилась или больше недоступна. Обновите список через /chats и выберите беседу командой /use.");
          return json({ ok: true, rejected_media: true });
        }
        if (reason.includes("telegram_bot_not_linked")) {
          await db.storage.from("chat-files").remove([imagePath]);
          await replyToTelegram(chatId, "Связь с ботом отключена. Для повторного подключения выполните /start.");
          return json({ ok: true, rejected_media: true });
        }
        throw new Error("telegram_photo_forward_failed");
      }
      messagePersisted = true;
      await replyToTelegram(chatId, "Изображение отправлено в RIM ✓");
      return json({ ok: true, message_id: messageId, media: "image" });
    } catch (error) {
      if (imagePath && !messagePersisted) {
        try { await db.storage.from("chat-files").remove([imagePath]); } catch { /* best-effort orphan cleanup */ }
      }
      const rejection = privateImageRejectionMessage(error);
      if (rejection) {
        await replyToTelegram(chatId, rejection);
        return json({ ok: true, ignored: true, reason: "private_image_rejected" });
      }
      throw error;
    }
  }

  if (!text) {
    await replyToTelegram(chatId, "Сейчас бот принимает текст, фотографии и изображения-документы JPG, PNG, WEBP или GIF размером до 5 МБ. Остальные типы вложений пока не поддерживаются.");
    return json({ ok: true });
  }

  const { data: messageId, error } = await db.rpc("rim_telegram_bot_send_message", {
    p_telegram_user_id: telegramUserId, p_update_id: updateId, p_text: text
  });
  if (error || !messageId) {
    const reason = String(error?.message || "");
    if (reason.includes("no_selected_conversation")) {
      await replyToTelegram(chatId, "Сначала выберите беседу: отправьте /chats, затем /use 1.");
      return json({ ok: true });
    }
    if (reason.includes("e2e_conversation_not_supported")) {
      await replyToTelegram(chatId, "Эта беседа защищена E2E и недоступна через Telegram-бота. Откройте её непосредственно в RIM.");
      return json({ ok: true });
    }
    throw new Error("telegram_message_forward_failed");
  }
  await replyToTelegram(chatId, "Отправлено в RIM ✓");
  return json({ ok: true, message_id: messageId });
}

async function handleDispatch(req: Request) {
  const supplied = req.headers.get("x-rim-telegram-dispatch-secret") ?? "";
  if (supplied.length < 32) return json({ ok: false }, 401);
  const authorized = await db.rpc("rim_telegram_dispatch_authorized", { p_secret: supplied });
  if (authorized.error || authorized.data !== true) return json({ ok: false }, 401);
  const { data: jobs, error } = await db.rpc("rim_telegram_claim_notifications_with_media", { p_limit: 10 });
  if (error) throw new Error("telegram_notification_claim_failed");
  let sent = 0, failed = 0;
  await Promise.all((jobs ?? []).map(async (job: any) => {
    try {
      const sender = String(job.sender_name || "Пользователь RIM").slice(0, 80);
      const conversation = String(job.conversation_title || "RIM").slice(0, 80);
      const body = String(job.body || "").slice(0, 3200);
      const notification = `RIM · ${conversation}\n${sender}: ${body}`;
      if (job.image_path) {
        const { data: signed, error: signedError } = await db.storage.from("chat-files").createSignedUrl(String(job.image_path), 120);
        if (signedError || !signed?.signedUrl) throw new Error("telegram_notification_media_sign_failed");
        const isGif = String(job.image_path).toLowerCase().endsWith(".gif");
        const mediaMethod = isGif ? "sendAnimation" : "sendPhoto";
        const mediaField = isGif ? "animation" : "photo";
        await telegram(mediaMethod, {
          chat_id: Number(job.telegram_chat_id),
          [mediaField]: signed.signedUrl,
          caption: notification.slice(0, 1024)
        });
        if (notification.length > 1024) {
          await telegram("sendMessage", {
            chat_id: Number(job.telegram_chat_id),
            text: notification.slice(1024, 4096),
            disable_web_page_preview: true
          });
        }
      } else {
        await telegram("sendMessage", { chat_id: Number(job.telegram_chat_id), text: notification, disable_web_page_preview: true });
      }
      const result = await db.rpc("rim_telegram_finish_notification", { p_id: job.id, p_success: true, p_error: null });
      if (result.error) throw new Error("notification_ack_failed");
      sent += 1;
    } catch (error) {
      failed += 1;
      await db.rpc("rim_telegram_finish_notification", {
        p_id: job.id, p_success: false,
        p_error: (error instanceof Error ? error.message : "delivery_failed").slice(0, 400)
      });
    }
  }));
  return json({ ok: true, sent, failed });
}

async function handlePublishRimPost(user: any, body: Record<string, unknown>) {
  const postId = String(body.post_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(postId)) return json({ error: "invalid_rim_post_id" }, 400);

  const { data: post, error: postError } = await db.from("channel_posts")
    .select("id,channel_id,author_id,body,image_path")
    .eq("id", postId)
    .maybeSingle();
  if (postError || !post) return json({ error: "rim_post_not_found" }, 404);

  const { data: channel, error: channelError } = await db.from("channels")
    .select("id,owner_id,title,e2e_mode")
    .eq("id", post.channel_id)
    .maybeSingle();
  if (channelError || !channel) return json({ error: "rim_channel_not_found" }, 404);
  let canPublish = String(channel.owner_id) === String(user.id);
  if (!canPublish) {
    const { data: membership, error: membershipError } = await db.from("channel_members")
      .select("role")
      .eq("channel_id", post.channel_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError) throw new Error("telegram_outbound_membership_lookup_failed");
    canPublish = membership?.role === "admin";
  }
  if (!canPublish) return json({ error: "rim_channel_publish_forbidden" }, 403);
  if (channel.e2e_mode !== "off") return json({ error: "e2e_channels_cannot_be_mirrored" }, 409);

  // Bridge ownership belongs to the channel owner, not necessarily the
  // administrator who authored this post. The role check above authorizes
  // admins; scope destinations to the channel's current owner to avoid both
  // dropping legitimate admin posts and using stale mappings after ownership
  // changes.
  const { data: bridges, error: bridgeError } = await db.from("rim_telegram_channel_bridges")
    .select("id,telegram_chat_id,sync_rim_to_telegram,is_active")
    .eq("owner_id", channel.owner_id)
    .eq("rim_channel_id", post.channel_id)
    .eq("is_active", true);
  if (bridgeError) throw new Error("telegram_outbound_bridge_lookup_failed");
  const targets = (bridges ?? []).filter((bridge: any) => bridge.sync_rim_to_telegram !== false);
  if (!targets.length) return json({ ok: true, sent: 0, skipped: true });

  // Split by Unicode code point, not UTF-16 code unit: String.slice() can
  // otherwise leave a dangling surrogate when a caption/chunk boundary lands
  // inside an emoji.
  const messageChars = Array.from(String(post.body ?? "")).slice(0, 12000);
  const messageText = messageChars.join("");
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const bridge of targets) {
    const claim = await db.rpc("rim_telegram_bridge_claim_outbound", {
      p_bridge_id: bridge.id,
      p_rim_post_id: post.id
    });
    if (claim.error) throw new Error("telegram_outbound_claim_failed");
    if (claim.data !== true) { skipped += 1; continue; }

    let telegramMessageId: number | null = null;
    try {
      const chatId = Number(bridge.telegram_chat_id);
      if (!Number.isSafeInteger(chatId) || chatId === 0) throw new Error("telegram_outbound_chat_id_invalid");

      if (post.image_path) {
        const imagePath = String(post.image_path);
        if (!imagePath.startsWith("channels/" + String(post.channel_id) + "/") || imagePath.includes("..") || imagePath.includes("\\")) {
          throw new Error("telegram_outbound_media_path_invalid");
        }
        const { data: signed, error: signedError } = await db.storage.from("chat-files")
          .createSignedUrl(imagePath, 120);
        if (signedError || !signed?.signedUrl) throw new Error("telegram_outbound_media_sign_failed");
        const isGif = String(post.image_path).toLowerCase().endsWith(".gif");
        const caption = messageChars.splice(0, 1024).join("");
        const mediaResult = await telegram(isGif ? "sendAnimation" : "sendPhoto", {
          chat_id: chatId,
          [isGif ? "animation" : "photo"]: signed.signedUrl,
          ...(caption ? { caption } : {})
        });
        telegramMessageId = Number(mediaResult?.message_id) || null;
        while (messageChars.length) {
          const chunk = messageChars.splice(0, 3800).join("");
          await telegram("sendMessage", { chat_id: chatId, text: chunk, disable_web_page_preview: true });
        }
      } else {
        if (!messageChars.length) throw new Error("telegram_outbound_empty_post");
        let first = true;
        while (messageChars.length) {
          const chunk = messageChars.splice(0, 3800).join("");
          const result = await telegram("sendMessage", {
            chat_id: chatId,
            text: chunk,
            disable_web_page_preview: true
          });
          if (first) telegramMessageId = Number(result?.message_id) || null;
          first = false;
        }
      }

      const finished = await db.rpc("rim_telegram_bridge_finish_outbound", {
        p_bridge_id: bridge.id,
        p_rim_post_id: post.id,
        p_success: true,
        p_telegram_message_id: telegramMessageId,
        p_error: null
      });
      if (finished.error || finished.data !== true) throw new Error("telegram_outbound_ack_failed");
      sent += 1;
    } catch (error) {
      failed += 1;
      const safeMessage = (error instanceof Error ? error.message : "delivery_failed").slice(0, 1000);
      const finished = await db.rpc("rim_telegram_bridge_finish_outbound", {
        p_bridge_id: bridge.id,
        p_rim_post_id: post.id,
        p_success: false,
        p_telegram_message_id: null,
        p_error: safeMessage
      });
      if (finished.error) console.error("telegram_outbound_failure_ack", String(finished.error.message || finished.error).slice(0, 300));
      console.error("telegram_outbound_delivery", safeMessage);
    }
  }

  return json({ ok: failed === 0, sent, failed, skipped });
}

async function handleWebhook(req: Request) {
  if (!TELEGRAM_BOT_TOKEN) return json({ ok: false, error: "telegram_bot_token_missing" }, 503);
  const supplied = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!supplied || supplied !== await webhookSecret()) return json({ ok: false }, 401);
  let raw: string;
  try {
    raw = await readBoundedRequest(req, 1024 * 1024);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === "request_too_large";
    return json({ ok: false, error: tooLarge ? "request_too_large" : "invalid_request_body" }, tooLarge ? 413 : 400);
  }
  let update: any;
  try { update = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid_json" }, 400); }

  if (update.message?.chat?.type === "private") {
    return handlePrivateBotMessage(update.message, Number(update.update_id));
  }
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
  if (req.method === "POST" && url.pathname.endsWith("/dispatch")) return handleDispatch(req);
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const user = await requireUser(req);
  if (!user) return json({ error: "unauthorized" }, 401);
  let raw: string;
  try {
    raw = await readBoundedRequest(req, 16 * 1024);
  } catch (error) {
    const tooLarge = error instanceof Error && error.message === "request_too_large";
    return json({ error: tooLarge ? "request_too_large" : "invalid_request_body" }, tooLarge ? 413 : 400);
  }
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: "invalid_json" }, 400); }
  const action = String(body.action ?? "");

  try {
    if (action === "publish_rim_post") return await handlePublishRimPost(user, body);
    if (action === "bot-info") {
      const webhook = await configureWebhook();
      const me = await telegram("getMe");
      return json({ bot: { id: me.id, username: me.username ?? null, first_name: me.first_name ?? null }, webhook_configured: webhook.configured });
    }
    if (action === "list") {
      const { data, error } = await db.from("rim_telegram_channel_bridges")
        .select("id,telegram_chat_id,telegram_username,telegram_title,rim_channel_id,is_active,sync_edits,include_source_link,sync_rim_to_telegram,created_at")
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

      const webhook = await configureWebhook();
      const { data: inserted, error: insertError } = await db.from("rim_telegram_channel_bridges").upsert({
        owner_id: user.id,
        telegram_chat_id: chatId,
        telegram_username: chat.username ?? null,
        telegram_title: String(chat.title ?? "").slice(0, 255),
        rim_channel_id: channelId,
        is_active: true,
        sync_edits: body.sync_edits !== false,
        include_source_link: body.include_source_link !== false,
        sync_rim_to_telegram: body.sync_rim_to_telegram !== false,
        updated_at: new Date().toISOString()
      }, { onConflict: "telegram_chat_id,rim_channel_id" })
        .select("id,telegram_chat_id,telegram_username,telegram_title,rim_channel_id,is_active,sync_edits,include_source_link,sync_rim_to_telegram")
        .single();
      if (insertError || !inserted) throw new Error("bridge_mapping_save_failed");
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

    if (action === "set_direction") {
      const id = String(body.bridge_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id) || typeof body.sync_rim_to_telegram !== "boolean") {
        return json({ error: "invalid_bridge_direction" }, 400);
      }
      const { data, error } = await db.from("rim_telegram_channel_bridges")
        .update({ sync_rim_to_telegram: body.sync_rim_to_telegram, updated_at: new Date().toISOString() })
        .eq("id", id).eq("owner_id", user.id)
        .select("id,sync_rim_to_telegram").maybeSingle();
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
    if (/telegram_getChatMember_failed:.*member list is inaccessible/i.test(message) ||
        /telegram_getChat_failed:.*chat not found/i.test(message)) {
      return json({ error: "telegram_bot_must_be_channel_admin",
        detail: "Telegram не разрешил проверить права бота. Добавьте бота администратором канала и повторите подключение." }, 409);
    }
    const transport = message.match(/^telegram_(request_timeout|network_unreachable):([A-Za-z]+)$/);
    if (transport) return json({
      error: transport[1] === "request_timeout" ? "telegram_api_timeout" : "telegram_api_unavailable",
      method: transport[2]
    }, 502);
    const rateLimit = message.match(/^telegram_rate_limited:([A-Za-z]+):(\d+)$/);
    if (rateLimit) return json({
      error: rateLimit[1] === "setWebhook" ? "telegram_webhook_rate_limited" : "telegram_api_rate_limited",
      retry_after: Number(rateLimit[2])
    }, 429);
    return json({ error: message.slice(0, 300) }, 500);
  }
});

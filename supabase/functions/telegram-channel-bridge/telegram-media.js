export const MAX_TELEGRAM_FILE_BYTES = 20 * 1024 * 1024;

export const MAX_PRIVATE_TELEGRAM_IMAGE_BYTES = 5 * 1024 * 1024;

export function privateImageRejectionMessage(error) {
  const code = String(error?.message ?? error ?? "");
  if (["telegram_private_image_too_large", "telegram_media_too_large"].includes(code)) {
    return "Изображение превышает ограничение 5 МБ. Отправьте файл меньшего размера.";
  }
  if ([
    "telegram_private_image_type_mismatch",
    "telegram_private_image_type_unsupported",
    "telegram_file_path_invalid",
    "telegram_photo_path_invalid",
    "conversation_membership_required",
    "telegram_media_size_invalid",
    "telegram_media_empty"
  ].includes(code)) {
    return "Не удалось подтвердить формат изображения. Отправьте JPG, PNG, WEBP или GIF.";
  }
  return null;
}

const PRIVATE_IMAGE_MIME_EXTENSIONS = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
});

export function collectPrivateTelegramImage(message) {
  const photos = Array.isArray(message?.photo) ? message.photo : [];
  if (photos.length) {
    const file = photos[photos.length - 1];
    const fileId = String(file?.file_id ?? "");
    return fileId ? {
      file_id: fileId,
      file_size: Number(file?.file_size ?? 0) || null,
      mime_type: "image/jpeg",
      file_name: "telegram-photo.jpg"
    } : null;
  }

  const document = message?.document;
  const mimeType = String(document?.mime_type ?? "").trim().toLowerCase();
  const fileId = String(document?.file_id ?? "");
  const extension = PRIVATE_IMAGE_MIME_EXTENSIONS[mimeType];
  if (!extension || !fileId) return null;
  return {
    file_id: fileId,
    file_size: Number(document?.file_size ?? 0) || null,
    mime_type: mimeType,
    file_name: String(document?.file_name || "telegram-image." + extension).slice(0, 180)
  };
}

export function sniffPrivateImageMime(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  const prefix = new TextDecoder().decode(bytes.subarray(0, 6));
  if (prefix === "GIF87a" || prefix === "GIF89a") return "image/gif";
  if (String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP") return "image/webp";
  return null;
}

export function privateImageExtension(mimeType) {
  return PRIVATE_IMAGE_MIME_EXTENSIONS[String(mimeType ?? "").trim().toLowerCase()] ?? null;
}


const ALLOWED_MEDIA_MIME_TYPES = new Set([
  "application/octet-stream", "application/pdf", "application/zip",
  "audio/aac", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav",
  "image/gif", "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/quicktime", "video/webm"
]);

export function isAllowedMediaMimeType(value) {
  return ALLOWED_MEDIA_MIME_TYPES.has(String(value ?? "").trim().toLowerCase());
}

const MIME_BY_EXTENSION = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime",
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg",
  wav: "audio/wav", pdf: "application/pdf", zip: "application/zip"
};

export function mimeTypeForExtension(extension) {
  return MIME_BY_EXTENSION[String(extension ?? "").toLowerCase()] ?? null;
}

export function safeMediaExtension(filePath, mimeType, kind) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(String(filePath ?? ""));
  if (match) return match[1].toLowerCase();
  const normalizedMime = String(mimeType ?? "").toLowerCase();
  // application/octet-stream is shared by arbitrary documents and Telegram TGS
  // stickers. It is not a globally unique extension signal.
  if (kind === "sticker" && normalizedMime === "application/octet-stream") return "tgs";
  const entry = Object.entries(MIME_BY_EXTENSION).find(([, mime]) => mime === normalizedMime);
  if (entry) return entry[0];
  if (kind === "photo") return "jpg";
  if (kind === "sticker") return "webp";
  return "bin";
}

export function collectTelegramMedia(message) {
  const result = [];
  const seen = new Set();
  const add = (file, kind, defaults = {}) => {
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

export async function readBoundedRequest(request, maxBytes) {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error("request_too_large");
  }
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("request_too_large");
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export async function readBoundedResponse(response, maxBytes = MAX_TELEGRAM_FILE_BYTES) {
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new Error("telegram_media_too_large");
  }
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.byteLength > maxBytes) throw new Error("telegram_media_size_invalid");
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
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

function getSourceLink(message) {
  const username = message?.chat?.username;
  if (username) return "https://t.me/" + username + "/" + message.message_id;
  const internalId = String(message?.chat?.id ?? "").replace(/^-100/, "");
  return internalId ? "https://t.me/c/" + internalId + "/" + message.message_id : null;
}

export function telegramBody(message, includeSource) {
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

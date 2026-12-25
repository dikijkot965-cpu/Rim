const MESSAGE_BODY_MAX_LENGTH = 4e3;
const MESSAGE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const CLIENT_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function createClientMessageId(cryptoRef = globalThis.crypto) {
  const value = cryptoRef?.randomUUID?.();
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new Error("\u0411\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0433\u0435\u043D\u0435\u0440\u0430\u0442\u043E\u0440 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440\u043E\u0432 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u0435\u043D.");
  }
  return value.toLowerCase();
}
function normalizeClientMessageId(value, maxLength = 128) {
  const id = String(value ?? "").trim();
  if (!id || id.length > maxLength || !CLIENT_MESSAGE_ID_PATTERN.test(id)) {
    throw new TypeError("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 client_message_id.");
  }
  return id;
}
const MESSAGE_IMAGE_EXTENSIONS = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
});
function normalizeMessageBody(rawBody) {
  const body = String(rawBody ?? "").trim();
  if (!body) return { ok: false, error: "\u041F\u0443\u0441\u0442\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u043D\u0435\u043B\u044C\u0437\u044F \u043E\u0442\u043F\u0440\u0430\u0432\u0438\u0442\u044C." };
  if (body.length > MESSAGE_BODY_MAX_LENGTH) {
    return { ok: false, error: `\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0434\u043B\u0438\u043D\u043D\u043E\u0435 (\u043C\u0430\u043A\u0441. ${MESSAGE_BODY_MAX_LENGTH} \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432).` };
  }
  return { ok: true, body };
}
function validateImageAttachment(file) {
  if (!file) return { ok: false, error: "\u0424\u0430\u0439\u043B \u043D\u0435 \u0432\u044B\u0431\u0440\u0430\u043D." };
  const ext = MESSAGE_IMAGE_EXTENSIONS[file.type || ""];
  if (!ext) return { ok: false, error: "\u0414\u043E\u043F\u0443\u0441\u0442\u0438\u043C\u044B JPEG, PNG, WebP \u0438 GIF." };
  if (typeof file.size === "number" && file.size > MESSAGE_IMAGE_MAX_BYTES) {
    return { ok: false, error: "\u0418\u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u0438\u0435 \u0431\u043E\u043B\u044C\u0448\u0435 5 \u041C\u0411." };
  }
  return { ok: true, file, ext };
}
function isOwnMessage(message, userId) {
  return Boolean(message && userId && String(message.sender_id) === String(userId));
}
export {
  MESSAGE_BODY_MAX_LENGTH,
  MESSAGE_IMAGE_EXTENSIONS,
  MESSAGE_IMAGE_MAX_BYTES,
  createClientMessageId,
  isOwnMessage,
  normalizeClientMessageId,
  normalizeMessageBody,
  validateImageAttachment
};

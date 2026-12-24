/**
 * JavaScript compatibility implementation for direct source-serving clients.
 * The TypeScript module is authoritative; npm check/test/build hooks regenerate
 * this ESM file from the typed source before validation and production bundling.
 */
/**
 * Pure message domain rules — no DOM, no Supabase.
 */
export const MESSAGE_BODY_MAX_LENGTH = 4000;
export const MESSAGE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** @typedef {string & { readonly __brand: 'RimClientMessageId' }} RimClientMessageId */

/** @param {Crypto|undefined} cryptoRef @returns {RimClientMessageId} */
export function createClientMessageId(cryptoRef = globalThis.crypto) {
  const value = cryptoRef?.randomUUID?.();
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Безопасный генератор идентификаторов сообщений недоступен.');
  }
  return /** @type {RimClientMessageId} */ (value.toLowerCase());
}

/** @param {unknown} value @param {number} [maxLength] @returns {RimClientMessageId} */
export function normalizeClientMessageId(value, maxLength = 128) {
  const id = String(value ?? '').trim();
  if (!id || id.length > maxLength || !/^[A-Za-z0-9_-]+$/.test(id)) throw new TypeError('Некорректный client_message_id.');
  return /** @type {RimClientMessageId} */ (id);
}

export const MESSAGE_IMAGE_EXTENSIONS = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
});

/**
 * @param {unknown} rawBody
 * @returns {{ ok: true, body: string } | { ok: false, error: string }}
 */
export function normalizeMessageBody(rawBody) {
  const body = String(rawBody ?? '').trim();
  if (!body) return { ok: false, error: 'Пустое сообщение нельзя отправить.' };
  if (body.length > MESSAGE_BODY_MAX_LENGTH) {
    return { ok: false, error: `Сообщение слишком длинное (макс. ${MESSAGE_BODY_MAX_LENGTH} символов).` };
  }
  return { ok: true, body };
}

/**
 * @param {File|Blob|null|undefined} file
 * @returns {{ ok: true, file: File|Blob, ext: string } | { ok: false, error: string }}
 */
export function validateImageAttachment(file) {
  if (!file) return { ok: false, error: 'Файл не выбран.' };
  const type = file.type || '';
  const ext = MESSAGE_IMAGE_EXTENSIONS[type];
  if (!ext) return { ok: false, error: 'Допустимы JPEG, PNG, WebP и GIF.' };
  if (typeof file.size === 'number' && file.size > MESSAGE_IMAGE_MAX_BYTES) {
    return { ok: false, error: 'Изображение больше 5 МБ.' };
  }
  return { ok: true, file, ext };
}

export function isOwnMessage(message, userId) {
  return Boolean(message && userId && String(message.sender_id) === String(userId));
}

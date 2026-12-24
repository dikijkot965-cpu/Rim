/**
 * Typed message-domain rules. This module remains DOM/Supabase independent.
 */

import type { ClientMessageId } from './message-contracts.ts';
export type { ClientMessageId } from './message-contracts.ts';

export const MESSAGE_BODY_MAX_LENGTH = 4000;
export const MESSAGE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export type MessageBodyResult =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly error: string };

export type ImageAttachment = Pick<Blob, 'type' | 'size'>;
export type ImageAttachmentResult =
  | { readonly ok: true; readonly file: ImageAttachment; readonly ext: string }
  | { readonly ok: false; readonly error: string };

export interface MessageSender {
  readonly sender_id?: unknown;
}

const CLIENT_MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createClientMessageId(cryptoRef: Crypto | undefined = globalThis.crypto): ClientMessageId {
  const value = cryptoRef?.randomUUID?.();
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new Error('Безопасный генератор идентификаторов сообщений недоступен.');
  }
  return value.toLowerCase() as ClientMessageId;
}

export function normalizeClientMessageId(value: unknown, maxLength = 128): ClientMessageId {
  const id = String(value ?? '').trim();
  if (!id || id.length > maxLength || !CLIENT_MESSAGE_ID_PATTERN.test(id)) {
    throw new TypeError('Некорректный client_message_id.');
  }
  return id as ClientMessageId;
}

export const MESSAGE_IMAGE_EXTENSIONS: Readonly<Record<string, string>> = Object.freeze({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif'
});

export function normalizeMessageBody(rawBody: unknown): MessageBodyResult {
  const body = String(rawBody ?? '').trim();
  if (!body) return { ok: false, error: 'Пустое сообщение нельзя отправить.' };
  if (body.length > MESSAGE_BODY_MAX_LENGTH) {
    return { ok: false, error: `Сообщение слишком длинное (макс. ${MESSAGE_BODY_MAX_LENGTH} символов).` };
  }
  return { ok: true, body };
}

export function validateImageAttachment(file: ImageAttachment | null | undefined): ImageAttachmentResult {
  if (!file) return { ok: false, error: 'Файл не выбран.' };
  const ext = MESSAGE_IMAGE_EXTENSIONS[file.type || ''];
  if (!ext) return { ok: false, error: 'Допустимы JPEG, PNG, WebP и GIF.' };
  if (typeof file.size === 'number' && file.size > MESSAGE_IMAGE_MAX_BYTES) {
    return { ok: false, error: 'Изображение больше 5 МБ.' };
  }
  return { ok: true, file, ext };
}

export function isOwnMessage(
  message: MessageSender | null | undefined,
  userId: unknown
): boolean {
  return Boolean(message && userId && String(message.sender_id) === String(userId));
}

/**
 * Typed pure outbox rules. Persistence and network remain in application ports.
 */

import { createClientMessageId, normalizeClientMessageId, type ClientMessageId } from './message.ts';

export const OUTBOX_STATUSES = Object.freeze(['pending', 'sending', 'sent', 'failed'] as const);
export type OutboxStatus = typeof OUTBOX_STATUSES[number];

export interface CreateOutboxItemInput {
  readonly conversationId?: unknown;
  readonly body?: unknown;
  readonly userId?: unknown;
  readonly clientMessageId?: unknown;
  readonly id?: unknown;
  readonly conversationType?: unknown;
  readonly conversationIsPrivate?: unknown;
  readonly replyToMessageId?: unknown;
  readonly topicId?: unknown;
  readonly clientCreatedAt?: unknown;
}

export interface OutboxItem {
  readonly id: ClientMessageId;
  readonly userId: string;
  readonly conversationId: string;
  readonly conversationType: string;
  readonly conversationIsPrivate: boolean | null;
  readonly body: string;
  readonly replyToMessageId: string | null;
  readonly topicId: string | null;
  readonly clientCreatedAt: number;
  readonly status: OutboxStatus;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly sentAt?: number;
  readonly nextAttemptAt?: number;
}

export type OutboxResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: string };

function errorText(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return fallback;
}

export function createOutboxItem(input: CreateOutboxItemInput = {}): OutboxResult<OutboxItem> {
  const conversationId = String(input.conversationId || '').trim();
  const body = String(input.body || '').trim();
  const userId = String(input.userId || '').trim();
  if (!userId) return { ok: false, error: 'Не удалось определить владельца очереди сообщений.' };
  if (!conversationId) return { ok: false, error: 'Нет conversationId для outbox.' };
  if (!body) return { ok: false, error: 'Пустое тело нельзя ставить в очередь.' };

  let id: ClientMessageId;
  try {
    id = normalizeClientMessageId(input.clientMessageId || input.id || `obx_${createClientMessageId()}`);
  } catch (error: unknown) {
    return { ok: false, error: errorText(error, 'Не удалось создать безопасный ID сообщения.') };
  }

  return {
    ok: true,
    value: Object.freeze({
      id,
      userId,
      conversationId,
      conversationType: String(input.conversationType || '').trim(),
      conversationIsPrivate: typeof input.conversationIsPrivate === 'boolean' ? input.conversationIsPrivate : null,
      body,
      replyToMessageId: input.replyToMessageId ? String(input.replyToMessageId) : null,
      topicId: input.topicId ? String(input.topicId) : null,
      clientCreatedAt: Number(input.clientCreatedAt) || Date.now(),
      status: 'pending' as const,
      attempts: 0,
      lastError: null
    })
  };
}

export function markOutboxSending(item: OutboxItem | null | undefined): OutboxResult<OutboxItem> {
  if (!item?.id) return { ok: false, error: 'Нет элемента outbox.' };
  if (item.status === 'sent') return { ok: false, error: 'Уже отправлено.' };
  return {
    ok: true,
    value: Object.freeze({ ...item, status: 'sending' as const, attempts: Number(item.attempts || 0) + 1 })
  };
}

export function markOutboxSent(item: OutboxItem | null | undefined): OutboxResult<OutboxItem> {
  if (!item?.id) return { ok: false, error: 'Нет элемента outbox.' };
  return {
    ok: true,
    value: Object.freeze({ ...item, status: 'sent' as const, lastError: null, sentAt: Date.now() })
  };
}

export function markOutboxFailed(
  item: OutboxItem | null | undefined,
  errorMessage: unknown
): OutboxResult<OutboxItem> {
  if (!item?.id) return { ok: false, error: 'Нет элемента outbox.' };
  return {
    ok: true,
    value: Object.freeze({
      ...item,
      status: 'failed' as const,
      lastError: String(errorMessage || 'Ошибка отправки'),
      nextAttemptAt: Date.now() + Math.min(15 * 60 * 1000, 1000 * (2 ** Math.min(Number(item.attempts || 1), 10)))
    })
  };
}

export function listRetryable(items: readonly OutboxItem[] | null | undefined, now = Date.now()): OutboxItem[] {
  return (items || []).filter(item =>
    item && (item.status === 'pending' || (item.status === 'failed' && Number(item.nextAttemptAt || 0) <= now))
  );
}

export function isNetworkLikeError(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code || '').toUpperCase();
    if (['TIMEOUT', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'NETWORK_ERROR', 'FETCH_ERROR'].includes(code)) return true;
  }
  const candidate = error instanceof Error ? error.message : String(error ?? '');
  const msg = candidate.toLowerCase();
  if (!msg) return false;
  return /network|fetch|offline|failed to fetch|timeout|время ожидания|истекло время|ожидания сервера|econn|socket|temporar|503|502|504/.test(msg);
}

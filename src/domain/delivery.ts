/**
 * Pure delivery-status rules for chat messages.
 */

export const DELIVERY = Object.freeze({
  QUEUED: 'queued',
  SENDING: 'sending',
  SENT: 'sent',
  READ: 'read',
  FAILED: 'failed'
} as const);

export type DeliveryStatus = typeof DELIVERY[keyof typeof DELIVERY];

export interface DeliveryMessage {
  readonly _rimOutboxPending?: boolean;
  readonly _rimOutboxStatus?: string;
  readonly _rimSendFailed?: boolean;
  readonly created_at?: string | number | Date | null;
  readonly id?: unknown;
  readonly sender_id?: unknown;
}

export interface DeliveryContext {
  readonly peerReadAt?: number | null;
  readonly receiptsEnabled?: boolean;
}

export interface DeliveryStatusView {
  readonly status: DeliveryStatus;
  readonly label: string;
  readonly ticks: string;
}

/**
 * Resolve client-visible delivery state for an own message.
 */
export function resolveDeliveryStatus(
  message: DeliveryMessage | null | undefined,
  ctx: DeliveryContext = {}
): DeliveryStatusView {
  if (message?._rimOutboxPending || message?._rimOutboxStatus === 'pending') {
    return { status: DELIVERY.QUEUED, label: 'В очереди', ticks: '⏳' };
  }
  if (message?._rimOutboxStatus === 'sending') {
    return { status: DELIVERY.SENDING, label: 'Отправляется', ticks: '…' };
  }
  if (message?._rimOutboxStatus === 'failed' || message?._rimSendFailed) {
    return { status: DELIVERY.FAILED, label: 'Не доставлено', ticks: '!' };
  }

  const receiptsEnabled = ctx.receiptsEnabled !== false;
  const peerReadAt = ctx.peerReadAt;
  if (receiptsEnabled && peerReadAt != null) {
    const ts = new Date(message?.created_at || 0).getTime();
    if (Number.isFinite(ts) && peerReadAt >= ts) {
      return { status: DELIVERY.READ, label: 'Прочитано', ticks: '✓✓' };
    }
  }

  if (message?.id && !String(message.id).startsWith('outbox:')) {
    return { status: DELIVERY.SENT, label: 'Отправлено', ticks: '✓' };
  }

  return { status: DELIVERY.SENT, label: 'Отправлено', ticks: '✓' };
}

export function shouldShowDeliveryTicks(
  message: DeliveryMessage | null | undefined,
  currentUserId: unknown
): boolean {
  if (!message) return false;
  if (message._rimOutboxPending) return true;
  return currentUserId != null && String(message.sender_id) === String(currentUserId);
}

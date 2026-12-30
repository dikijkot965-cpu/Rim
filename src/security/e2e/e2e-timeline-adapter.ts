export interface E2ELocalMessageInput {
  readonly messageId?: unknown;
  readonly conversationId?: unknown;
  readonly senderId?: unknown;
  readonly body?: unknown;
  readonly media?: unknown;
  readonly timestamp?: unknown;
  readonly replyTo?: unknown;
  readonly deliveryState?: unknown;
}

export interface RimE2ETimelineMessage extends Record<string, unknown> {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
  reply_to_message_id: string | null;
  _rimE2E: true;
  _rimLocalOnly: true;
  _rimEncrypted: true;
  _rimE2EDirection: 'outgoing' | 'incoming';
  _rimE2EMedia?: unknown;
  _rimOutboxPending?: true;
  _rimE2EOutboxPending?: true;
  _rimE2EOutboxFailed?: true;
}

export interface RimTimelineRow extends Record<string, unknown> {
  readonly id: string | number;
  readonly created_at: string;
  readonly conversation_id?: string;
  readonly sender_id?: string;
  readonly body?: string;
  readonly _rimLocalOnly?: boolean;
}

export function toRimE2ETimelineMessage(
  message: E2ELocalMessageInput | null | undefined,
  currentUserId: unknown
): RimE2ETimelineMessage | null {
  const id = String(message?.messageId || '');
  const conversationId = String(message?.conversationId || '');
  if (!id || !conversationId || !message) return null;
  const senderId = String(message.senderId || '');
  const timestamp = message.timestamp == null ? Date.now() : Number(message.timestamp);
  const candidateDate = new Date(Number.isFinite(timestamp) ? timestamp : Date.now());
  const date = Number.isFinite(candidateDate.getTime()) ? candidateDate : new Date(Date.now());
  return {
    id,
    conversation_id: conversationId,
    sender_id: senderId,
    body: String(message.body ?? ''),
    ...(message.media ? { _rimE2EMedia: message.media } : {}),
    created_at: date.toISOString(),
    reply_to_message_id: message.replyTo ? String(message.replyTo) : null,
    _rimE2E: true,
    _rimLocalOnly: true,
    _rimEncrypted: true,
    _rimE2EDirection: String(currentUserId || '') === senderId ? 'outgoing' : 'incoming',
    ...(message.deliveryState === 'pending' ? { _rimOutboxPending: true, _rimE2EOutboxPending: true } : {}),
    ...(message.deliveryState === 'failed' ? { _rimOutboxPending: true, _rimE2EOutboxFailed: true } : {})
  };
}

export function mergeRimE2ETimelineMessages(
  serverRows: readonly RimTimelineRow[] = [],
  localRows: readonly unknown[] = [],
  currentUserId: unknown = ''
): RimTimelineRow[] {
  const byId = new Map<string, RimTimelineRow>();
  for (const row of Array.isArray(serverRows) ? serverRows : []) {
    if (isRecord(row) && row.id != null && typeof row.created_at === 'string') byId.set(String(row.id), row as RimTimelineRow);
  }
  for (const raw of Array.isArray(localRows) ? localRows : []) {
    const row = toRimE2ETimelineMessage(isRecord(raw) ? raw as E2ELocalMessageInput : null, currentUserId);
    if (!row) continue;
    const existing = byId.get(String(row.id));
    // A local encrypted record wins over a same-ID server record. This is
    // defensive: correctly encrypted RIM messages should not have a plaintext
    // chat_messages row at all.
    byId.set(String(row.id), existing?._rimLocalOnly ? { ...existing, ...row } : row);
  }
  return [...byId.values()].sort((a, b) => {
    const delta = new Date((a.created_at || 0) as string | number).getTime() -
      new Date((b.created_at || 0) as string | number).getTime();
    return delta || String(a.id).localeCompare(String(b.id));
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

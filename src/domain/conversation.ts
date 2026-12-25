/**
 * Pure conversation domain helpers — no DOM, no network.
 */
export interface ConversationProfile { readonly display_name?: string | null; }
export interface ConversationPeer {
  readonly display_name?: string | null;
  readonly username?: string | null;
}
export type ConversationDateValue = string | number | Date;
export interface ConversationSummary {
  readonly id?: string | number | null;
  readonly type?: string | null;
  readonly title?: string | null;
  readonly username?: string | null;
  readonly _rimLastMessageAt?: ConversationDateValue | null;
  readonly last_message_at?: ConversationDateValue | null;
  readonly updated_at?: ConversationDateValue | null;
  readonly created_at?: ConversationDateValue | null;
  readonly _rimLastMessagePreview?: string | null;
  readonly other_profile?: ConversationProfile | null;
  readonly peer_profile?: ConversationProfile | null;
}
export interface MessagePreviewInput {
  readonly body?: unknown;
  readonly image_path?: unknown;
  readonly attachment_path?: unknown;
  readonly attachment_name?: unknown;
  readonly sticker_id?: unknown;
}
export const isDirectConversation = (conversation: ConversationSummary | null | undefined): boolean =>
  conversation?.type === 'direct';
export const isGroupConversation = (conversation: ConversationSummary | null | undefined): boolean =>
  conversation?.type === 'group';
export const displayConversationTitle = (
  conversation: ConversationSummary | null | undefined,
  peer: ConversationPeer | null | undefined
): string => {
  if (isDirectConversation(conversation)) {
    return peer?.display_name?.trim()
      || peer?.username?.trim()
      || conversation?.title?.trim()
      || conversation?.other_profile?.display_name?.trim()
      || conversation?.peer_profile?.display_name?.trim()
      || 'Личные сообщения';
  }
  return conversation?.title?.trim() || 'Групповая беседа';
};
export function conversationActivityTime(conversation: ConversationSummary | null | undefined): number {
  const raw = conversation?._rimLastMessageAt
    || conversation?.last_message_at
    || conversation?.updated_at
    || conversation?.created_at;
  const value = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(value) ? value : 0;
}
/** Stable sort for conversation list: last activity desc, then id. */
export function compareConversationsByActivity(
  a: ConversationSummary | null | undefined,
  b: ConversationSummary | null | undefined
): number {
  const delta = conversationActivityTime(b) - conversationActivityTime(a);
  if (delta) return delta;
  return String(b?.id ?? '').localeCompare(String(a?.id ?? ''));
}
export function sortConversationsByActivity(
  list: readonly ConversationSummary[] | null | undefined
): ConversationSummary[] {
  return [...(list || [])].sort(compareConversationsByActivity);
}
/** Filter by search query against title and optional peer labels. */
export function filterConversations(
  list: readonly ConversationSummary[] | null | undefined,
  query: unknown,
  peerTitleById: Readonly<Record<string, unknown>> = {}
): readonly ConversationSummary[] {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return list || [];
  return (list || []).filter(chat => {
    const title = String(
      chat?.title
      || peerTitleById[String(chat?.id)]
      || chat?.other_profile?.display_name
      || chat?.peer_profile?.display_name
      || ''
    ).toLowerCase();
    const type = String(chat?.type || '').toLowerCase();
    const preview = String(chat?._rimLastMessagePreview || '').toLowerCase();
    return title.includes(q) || type.includes(q) || preview.includes(q);
  });
}
export function conversationSubtitle(conversation: ConversationSummary | null | undefined): string {
  if (conversation?._rimLastMessagePreview) return String(conversation._rimLastMessagePreview).slice(0, 100);
  if (isDirectConversation(conversation)) return 'Личные сообщения';
  if (isGroupConversation(conversation)) return 'Групповая беседа';
  if (conversation?.type === 'channel') return conversation?.username ? '@' + conversation.username : 'Канал';
  return '';
}
export function messagePreview(message: MessagePreviewInput | null | undefined): string {
  const body = String(message?.body || '').replace(/\s+/g, ' ').trim();
  if (body) return body.slice(0, 100);
  if (message?.image_path) return 'Фото';
  if (message?.attachment_path) {
    return message.attachment_name ? `Файл: ${message.attachment_name}` : 'Вложение';
  }
  if (message?.sticker_id) return 'Стикер';
  return 'Новое сообщение';
}

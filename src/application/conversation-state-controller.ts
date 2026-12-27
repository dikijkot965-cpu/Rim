/**
 * Owns the application-level conversation projection: activity ordering, unread counters,
 * latest-message previews, read cursor writes, and chat-list Realtime updates.
 * The legacy renderer remains the DOM contract; this controller owns the state feeding it.
 */
import {
  conversationActivityTime,
  compareConversationsByActivity as compareConversations,
  messagePreview,
  type ConversationSummary,
  type MessagePreviewInput
} from '../domain/conversation.js';

export { conversationActivityTime, compareConversations, messagePreview };

export interface ConversationStateRecord {
  id: string | number;
  type?: string | null;
  title?: string | null;
  username?: string | null;
  other_profile?: { display_name?: string | null } | null;
  peer_profile?: { display_name?: string | null } | null;
  _rimEntityKind?: string | null;
  is_secret?: boolean;
  e2e_mode?: string | null;
  last_message_at?: string | number | Date | null;
  updated_at?: string | number | Date | null;
  created_at?: string | number | Date | null;
  _rimLastMessageAt?: string | number | Date | null;
  _rimLastMessageCreatedAt?: string | number | Date | null;
  _rimLastMessageId?: string | number | null;
  _rimLastMessageSenderId?: string | number | null;
  _rimLastMessageRead?: boolean;
  _rimLastMessagePreview?: string | null;
  _rimLastMessagePreviewResolved?: boolean;
  _rimLastMessageDeliveryState?: string | null;
  _rimUnreadCount?: number;
}
export interface ConversationStateMessage extends MessagePreviewInput {
  id?: string | number | null;
  conversation_id?: string | number | null;
  sender_id?: string | number | null;
  created_at?: string | number | Date | null;
}
export interface ConversationStateReadState {
  conversation_id: string | number;
  user_id?: string | number;
  last_read_at?: string | null;
}
export interface ConversationStateE2EMessage {
  id?: string | number | null;
  messageId?: string | number | null;
  conversationId?: string | number | null;
  conversation_id?: string | number | null;
  senderId?: string | number | null;
  sender_id?: string | number | null;
  deliveryState?: string | null;
  direction?: string | null;
  timestamp?: string | number | null;
  created_at?: string | Date | null;
  body?: unknown;
  media?: { mimeType?: string | null } | null;
}
export interface ConversationStateE2EStore {
  getConversation(conversationId: string, options: { limit: number; expectedUserId: string }): Promise<ConversationStateE2EMessage[] | null | undefined>;
  getLatestConversationMessage?: (conversationId: string, options: { expectedUserId: string }) => Promise<ConversationStateE2EMessage | null | undefined>;
}
export interface ConversationStateOperationResult<T> {
  ok: boolean;
  value?: T | null;
  error?: Error | null;
}
export interface ConversationStateRepository {
  getReadStates(conversationIds: string[], userId: string | number): Promise<ConversationStateOperationResult<ConversationStateReadState[]>>;
  countUnreadMessages(conversationId: string, userId: string | number, lastReadAt?: string | null): Promise<ConversationStateOperationResult<number>>;
  getLatestMessage?: (conversationId: string | number) => Promise<ConversationStateOperationResult<ConversationStateMessage | null>>;
  markRead(payload: {
    user_id: string | number;
    conversation_id: string | number;
    last_read_message_id: string | number;
    last_read_at: string | number | Date;
  }): Promise<ConversationStateOperationResult<boolean>>;
}
export interface ConversationStateQueryResponse<T> {
  data: T | null;
  error: Error | null;
  count?: number | null;
}
export interface ConversationStateQueryBuilder<T> extends PromiseLike<ConversationStateQueryResponse<T>> {
  select(columns: string, options?: { count?: 'exact'; head?: boolean }): ConversationStateQueryBuilder<T>;
  in(column: string, values: string[]): ConversationStateQueryBuilder<T>;
  order(column: string, options: { ascending: boolean }): ConversationStateQueryBuilder<T>;
  neq(column: string, value: string): ConversationStateQueryBuilder<T>;
  limit(count: number): ConversationStateQueryBuilder<T>;
}
export interface ConversationStateRealtimeChannel {
  on(event: 'postgres_changes', filter: { event: '*'; schema: 'public'; table: 'chat_messages' | 'conversation_read_state' }, callback: (payload: unknown) => void): ConversationStateRealtimeChannel;
  subscribe(): ConversationStateRealtimeChannel;
}
export interface ConversationStateClient {
  from<T = unknown>(table: string): ConversationStateQueryBuilder<T>;
  channel(name: string): ConversationStateRealtimeChannel;
  removeChannel?: (channel: ConversationStateRealtimeChannel) => Promise<unknown>;
}
export interface ConversationStateControllerOptions {
  repository: ConversationStateRepository;
  client?: ConversationStateClient | null;
  getConversations: () => ConversationStateRecord[];
  getUser: () => { id?: string | number | null } | null;
  getPreferences?: () => { showRead?: boolean };
  getE2EMessageStore?: (() => ConversationStateE2EStore | null) | null;
  getActiveConversation: () => ConversationStateRecord | null;
  getMessages: () => ConversationStateMessage[];
  renderList: () => void;
  logger?: { warn?: (event: string, details?: Record<string, unknown>) => void } | null;
  maxConcurrentCounts?: number;
}
export interface ConversationStateMessagePayload {
  eventType?: string;
  event?: string;
  new?: ConversationStateMessage;
  old?: ConversationStateMessage;
}
export interface ConversationStateReadStatePayload {
  new?: ConversationStateReadState;
  old?: ConversationStateReadState;
}

function conversationStateErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && error.message) return String(error.message);
  return String(error);
}

function timestampValue(value: string | number | Date | null | undefined): number {
  if (value == null || value === '') return 0;
  const timestamp = new Date(value instanceof Date ? value.getTime() : value).getTime();
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function isNewerMessage(incomingTime: number, incomingId: string, currentTime: number, currentId: string): boolean {
  if (!Number.isFinite(incomingTime)) return false;
  if (incomingTime > currentTime) return true;
  if (incomingTime < currentTime) return false;
  return !currentId || String(incomingId ?? '').localeCompare(String(currentId)) > 0;
}

function resultValue<T>(result: ConversationStateOperationResult<T> | null | undefined, fallback: T): T {
  if (!result?.ok) throw result?.error || new Error('Conversation state operation failed');
  return result.value ?? fallback;
}

function applyLatestMessage(chat: ConversationStateRecord | null | undefined, message: ConversationStateMessage | null | undefined): boolean {
  if (!chat || !message?.created_at) return false;
  const incomingTime = timestampValue(message.created_at);
  const currentTime = conversationActivityTime(chat as ConversationSummary);
  if (!Number.isFinite(incomingTime)) return false;
  const incomingId = String(message.id ?? '');
  const currentId = String(chat._rimLastMessageId ?? '');
  if (!isNewerMessage(incomingTime, incomingId, currentTime, currentId)) return false;
  chat._rimLastMessageAt = message.created_at;
  chat._rimLastMessageCreatedAt = message.created_at;
  chat._rimLastMessageId = message.id || null;
  chat._rimLastMessageSenderId = message.sender_id || null;
  chat._rimLastMessageRead = false;
  chat._rimLastMessagePreview = messagePreview(message);
  chat._rimLastMessagePreviewResolved = true;
  return true;
}

export class ConversationStateController {
  readonly repository: ConversationStateRepository;
  readonly client: ConversationStateClient | null;
  readonly getConversations: () => ConversationStateRecord[];
  readonly getUser: () => { id?: string | number | null } | null;
  readonly getPreferences: () => { showRead?: boolean };
  readonly getE2EMessageStore: (() => ConversationStateE2EStore | null) | null;
  readonly getActiveConversation: () => ConversationStateRecord | null;
  readonly getMessages: () => ConversationStateMessage[];
  readonly renderList: () => void;
  readonly logger: ConversationStateControllerOptions['logger'];
  readonly maxConcurrentCounts: number;
  refreshToken: number;
  activityRefreshToken: number;
  messageChannel: ConversationStateRealtimeChannel | null;
  readStateChannel: ConversationStateRealtimeChannel | null;
  startedForUser: string | null;
  realtimeSequence: number;
  lastMarkedMessageByConversation: Map<string, string>;
  constructor({ repository, client = null, getConversations, getUser, getPreferences = () => ({}), getE2EMessageStore = null, getActiveConversation, getMessages, renderList, logger, maxConcurrentCounts = 6 }: ConversationStateControllerOptions) {
    this.repository = repository;
    this.client = client;
    this.getConversations = getConversations;
    this.getUser = getUser;
    this.getPreferences = getPreferences;
    this.getE2EMessageStore = getE2EMessageStore;
    this.getActiveConversation = getActiveConversation;
    this.getMessages = getMessages;
    this.renderList = renderList;
    this.logger = logger;
    this.maxConcurrentCounts = Math.max(1, Math.min(12, Math.trunc(maxConcurrentCounts) || 6));
    this.refreshToken = 0;
    this.activityRefreshToken = 0;
    this.messageChannel = null;
    this.readStateChannel = null;
    this.startedForUser = null;
    this.realtimeSequence = 0;
    this.lastMarkedMessageByConversation = new Map();
  }

  sort(): ConversationStateRecord[] {
    const rows = this.getConversations?.() || [];
    rows.sort((a, b) => compareConversations(a as ConversationSummary, b as ConversationSummary));
    return rows;
  }

  noteOutgoing(message: ConversationStateMessage, conversationId?: string | number | null): void {
    const id = conversationId || message?.conversation_id;
    if (!id) return;
    const chat = (this.getConversations?.() || []).find(row => String(row.id) === String(id));
    if (!chat) return;
    applyLatestMessage(chat, {
      ...message,
      created_at: message?.created_at || new Date().toISOString()
    });
    this.sort();
    try { this.renderList?.(); } catch { /* ignore */ }
  }

  async hydrateActivity(conversationIds: Array<string | number> | null = null, { render = true }: { render?: boolean } = {}): Promise<void> {
    const rows = this.getConversations?.() || [];
    const userId = String(this.getUser?.()?.id ?? '');
    if (!userId) return;
    const client = this.client;
    if (!client) { await this.hydrateSecretPreviews(userId, { render }); return; }
    // Legacy chat_messages previews/read cursors are not authoritative for
    // device-local E2E conversations. Keep their encrypted/local projection
    // out of this plaintext hydration path.
    const eligibleRows = rows.filter(row => row?._rimEntityKind !== 'channel' && row?.type !== 'channel'
      && row?.is_secret !== true && row?.e2e_mode !== 'required');
    const allowedIds = new Set(eligibleRows.map(row => String(row.id)));
    const ids = (conversationIds || [...allowedIds]).map(String).filter(id => allowedIds.has(id));
    if (!ids.length) { await this.hydrateSecretPreviews(userId, { render }); return; }
    const token = ++this.activityRefreshToken;
    try {
      // Query every membership batch concurrently with a small cap. The
      // previous serial loop added one network round-trip per 200 chats to
      // startup even though all batches are independent.
      const latest = new Map<string, ConversationStateMessage>();
      const batches: Array<{ ids: string[]; limit: number }> = [];
      for (let offset = 0; offset < ids.length; offset += 200) {
        const batch = ids.slice(offset, offset + 200);
        batches.push({ ids: batch, limit: Math.min(1000, Math.max(100, batch.length * 5)) });
      }
      const batchResults: ConversationStateMessage[][] = new Array(batches.length);
      let batchCursor = 0;
      const batchWorkers = Array.from({ length: Math.min(4, batches.length) }, async () => {
        while (batchCursor < batches.length) {
          const index = batchCursor++;
          const batch = batches[index];
          const { data, error } = await client
            .from<ConversationStateMessage[]>('chat_messages')
            .select('id,conversation_id,sender_id,body,image_path,sticker_id,created_at')
            .in('conversation_id', batch.ids)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(batch.limit);
          if (error) throw error;
          batchResults[index] = data || [];
        }
      });
      await Promise.all(batchWorkers);
      if (token !== this.activityRefreshToken || String(this.getUser?.()?.id ?? '') !== userId) return;

      const missingLatestIds: string[] = [];
      for (let index = 0; index < batches.length; index += 1) {
        const batch = batches[index];
        const data = batchResults[index] || [];
        for (const message of data) {
          const key = String(message.conversation_id);
          const current = latest.get(key);
          const incomingTime = timestampValue(message.created_at);
          const currentTime = timestampValue(current?.created_at);
          if (!current || incomingTime > currentTime
            || (incomingTime === currentTime && String(message.id || '').localeCompare(String(current.id || '')) > 0)) {
            latest.set(key, message);
          }
        }
        // A very active conversation can fill a page and starve quieter chats.
        if (data.length >= batch.limit) {
          missingLatestIds.push(...batch.ids.filter(id => !latest.has(String(id))));
        }
      }
      if (missingLatestIds.length && typeof this.repository?.getLatestMessage === 'function') {
        let cursor = 0;
        const workers = Array.from({ length: Math.min(this.maxConcurrentCounts, missingLatestIds.length) }, async () => {
          while (cursor < missingLatestIds.length) {
            const id = missingLatestIds[cursor++];
            try {
              const result = await this.repository.getLatestMessage!(id);
              if (token !== this.activityRefreshToken || String(this.getUser?.()?.id ?? '') !== userId) return;
              if (result?.ok && result.value) latest.set(String(id), result.value);
            } catch (fallbackError) {
              this.logger?.warn?.('conversations.activity.latest_fallback.failed', {
                conversationId: id, message: conversationStateErrorMessage(fallbackError)
              });
            }
          }
        });
        await Promise.all(workers);
      }
      // Read ticks in the sidebar are meaningful only for direct chats and
      // only for the current user's own latest message. Read the peer cursor
      // in bounded batches; failure degrades to a single sent tick, never to
      // a fabricated "read" state.
      const showReadReceipts = this.getPreferences?.()?.showRead !== false;
      const directIds = showReadReceipts ? eligibleRows
        .filter(chat => {
          const latestMessage = latest.get(String(chat.id));
          return chat.type === 'direct' && latestMessage?.sender_id != null
            && String(latestMessage.sender_id) === userId;
        })
        .map(chat => String(chat.id)) : [];
      const peerReadAt = new Map<string, number>();
      for (let offset = 0; offset < directIds.length; offset += 200) {
        const batch = directIds.slice(offset, offset + 200);
        try {
          const { data, error } = await client.from<ConversationStateReadState[]>('conversation_read_state')
            .select('conversation_id,last_read_at')
            .neq('user_id', userId)
            .in('conversation_id', batch);
          if (error) throw error;
          for (const state of data || []) {
            const value = timestampValue(state.last_read_at);
            const key = String(state.conversation_id);
            if (value > (peerReadAt.get(key) || 0)) peerReadAt.set(key, value);
          }
        } catch (error) {
          this.logger?.warn?.('conversations.preview.read_receipts.failed', {
            message: conversationStateErrorMessage(error)
          });
          break;
        }
        if (token !== this.activityRefreshToken || String(this.getUser?.()?.id ?? '') !== userId) return;
      }

      const hydratedIds = new Set(ids);
      for (const chat of eligibleRows) {
        if (!hydratedIds.has(String(chat.id))) continue;
        const message = latest.get(String(chat.id));
        chat._rimLastMessagePreviewResolved = true;
        if (!message) continue;
        const incomingTime = timestampValue(message.created_at);
        const currentTime = conversationActivityTime(chat);
        const currentId = String(chat._rimLastMessageId || '');
        const incomingId = String(message.id || '');
        // Do not let a delayed hydration overwrite a newer Realtime preview.
        if (!Number.isFinite(incomingTime) || incomingTime < currentTime
          || (incomingTime === currentTime && currentId && incomingId.localeCompare(currentId) < 0)) continue;
        // last_message_at is the repository's persisted ordering watermark.
        // Hydrating a preview must not replace it with a message timestamp and
        // reorder the sidebar while the list is being enriched.
        if (!chat.last_message_at) chat._rimLastMessageAt = message.created_at;
        chat._rimLastMessageCreatedAt = message.created_at;
        chat._rimLastMessageId = message.id || null;
        chat._rimLastMessageSenderId = message.sender_id || null;
        chat._rimLastMessageRead = showReadReceipts && String(message.sender_id || '') === userId
          && (peerReadAt.get(String(chat.id)) || 0) >= incomingTime;
        chat._rimLastMessagePreview = messagePreview(message);
      }
      if (render && token === this.activityRefreshToken && String(this.getUser?.()?.id ?? '') === userId) {
        try { this.renderList?.(); } catch { /* ignore */ }
      }
    } catch (error) {
      this.logger?.warn?.('conversations.activity.hydrate.failed', { message: conversationStateErrorMessage(error) });
    }
    await this.hydrateSecretPreviews(userId, { render });
  }

  async hydrateSecretPreviews(expectedUserId: string | null = null, { render = true }: { render?: boolean } = {}): Promise<void> {
    const userId = String(expectedUserId || this.getUser?.()?.id || '');
    const store = this.getE2EMessageStore?.();
    if (!userId || !store?.getConversation) return;
    const rows = (this.getConversations?.() || []).filter(chat =>
      chat?.is_secret === true || chat?.e2e_mode === 'required'
    );
    if (!rows.length) return;
    let cursor = 0;
    let changed = false;
    const workers = Array.from({ length: Math.min(3, rows.length) }, async () => {
      while (cursor < rows.length) {
        const chat = rows[cursor++];
        if (String(this.getUser?.()?.id || '') !== userId) return;
        try {
          // Decrypt only this account's device-local cache. No plaintext goes to Supabase.
          const latest = typeof store.getLatestConversationMessage === 'function'
            ? await store.getLatestConversationMessage(String(chat.id), { expectedUserId: userId })
            : (await store.getConversation(String(chat.id), { limit: 1, expectedUserId: userId }))?.slice(-1)[0];
          if (String(this.getUser?.()?.id || '') !== userId) return;
          if (!latest) {
            chat._rimLastMessagePreviewResolved = true;
            changed = true;
            continue;
          }
          const timestamp = Number(latest.timestamp);
          const createdAt = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp).toISOString() : null;
          if (!createdAt) continue;
          const currentTime = timestampValue(chat._rimLastMessageCreatedAt);
          const incomingId = String(latest.messageId || latest.id || '');
          const currentId = String(chat._rimLastMessageId || '');
          if (!isNewerMessage(timestampValue(createdAt), incomingId, currentTime, currentId)) continue;
          chat._rimLastMessageCreatedAt = createdAt;
          const activityWatermark = Math.max(timestampValue(chat.last_message_at), timestampValue(createdAt));
          chat._rimLastMessageAt = activityWatermark ? new Date(activityWatermark).toISOString() : createdAt;
          chat._rimLastMessageId = latest.messageId || null;
          chat._rimLastMessageSenderId = latest.senderId || null;
          chat._rimLastMessageDeliveryState = latest.deliveryState || null;
          chat._rimLastMessagePreview = messagePreview({
            body: latest.body,
            image_path: latest.media?.mimeType?.startsWith('image/') ? 'e2e-local-media' : null,
            attachment_path: latest.media && !latest.media?.mimeType?.startsWith('image/') ? 'e2e-local-media' : null
          });
          chat._rimLastMessagePreviewResolved = true;
          changed = true;
        } catch (error) {
          this.logger?.warn?.('conversations.secret_preview.local_hydration.failed', {
            conversationId: String(chat.id), message: conversationStateErrorMessage(error) || String(error)
          });
        }
      }
    });
    await Promise.all(workers);
    if (changed && render && String(this.getUser?.()?.id || '') === userId) {
      this.sort();
      try { this.renderList?.(); } catch { /* best effort */ }
    }
  }

  noteE2EMessage(message: ConversationStateE2EMessage): boolean {
    const userId = String(this.getUser?.()?.id || '');
    const conversationId = String(message?.conversationId || message?.conversation_id || '');
    if (!userId || !conversationId) return false;
    const chat = (this.getConversations?.() || []).find(row => String(row.id) === conversationId
      && (row.is_secret === true || row.e2e_mode === 'required'));
    if (!chat) return false;
    const rawTimestamp = Number(message?.timestamp);
    const createdAt = Number.isFinite(rawTimestamp) && rawTimestamp > 0
      ? new Date(rawTimestamp).toISOString()
      : (message?.created_at || new Date().toISOString());
    const incomingTime = timestampValue(createdAt);
    const currentTime = timestampValue(chat._rimLastMessageCreatedAt);
    const incomingId = String(message.messageId || message.id || '');
    const currentId = String(chat._rimLastMessageId || '');
    if (!isNewerMessage(incomingTime, incomingId, currentTime, currentId)) return false;
    const activityWatermark = Math.max(timestampValue(chat.last_message_at), timestampValue(createdAt));
    chat._rimLastMessageAt = activityWatermark ? new Date(activityWatermark).toISOString() : createdAt;
    chat._rimLastMessageCreatedAt = createdAt;
    chat._rimLastMessageId = message.messageId || message.id || null;
    chat._rimLastMessageSenderId = message.senderId || message.sender_id || null;
    chat._rimLastMessageDeliveryState = message.deliveryState || (message.direction === 'outgoing' ? 'sent' : null);
    chat._rimLastMessagePreview = messagePreview({
      body: message.body,
      image_path: message.media?.mimeType?.startsWith('image/') ? 'e2e-local-media' : null,
      attachment_path: message.media && !message.media?.mimeType?.startsWith('image/') ? 'e2e-local-media' : null
    });
    chat._rimLastMessagePreviewResolved = true;
    this.sort();
    try { this.renderList?.(); } catch { /* best effort */ }
    return true;
  }

  async refreshUnread(onlyConversationIds: Array<string | number> | null = null): Promise<void> {
    const token = ++this.refreshToken;
    const user = this.getUser?.();
    const allConversations = this.getConversations?.() || [];
    const filterIds = onlyConversationIds ? new Set(onlyConversationIds.map(String)) : null;
    const eligible = allConversations.filter(chat => chat?._rimEntityKind !== 'channel' && chat?.type !== 'channel'
      && chat?.is_secret !== true && chat?.e2e_mode !== 'required');
    const conversations = filterIds ? eligible.filter(chat => filterIds.has(String(chat.id))) : eligible;
    if (!user?.id || !conversations.length) {
      for (const chat of conversations) chat._rimUnreadCount = 0;
      return;
    }
    const userId = user.id;
    const ids = conversations.map(chat => String(chat.id)).filter(Boolean);
    try {
      const states = resultValue(await this.repository.getReadStates(ids, userId), []);
      if (token !== this.refreshToken || String(this.getUser?.()?.id ?? '') !== String(userId)) return;
      const readAt = new Map<string, string | null>((states || []).map(row => [String(row.conversation_id), row.last_read_at || null] as const));
      const counts = new Map<string, number>();
      let cursor = 0;
      const workers = Array.from({ length: Math.min(this.maxConcurrentCounts, ids.length) }, async () => {
        while (cursor < ids.length) {
          if (token !== this.refreshToken || String(this.getUser?.()?.id ?? '') !== String(userId)) return;
          const index = cursor++;
          const id = ids[index];
          const count = resultValue(await this.repository.countUnreadMessages(id, userId, readAt.get(id)), 0);
          if (token !== this.refreshToken || String(this.getUser?.()?.id ?? '') !== String(userId)) return;
          counts.set(id, Number(count) || 0);
        }
      });
      await Promise.all(workers);
      if (token !== this.refreshToken || String(this.getUser?.()?.id) !== String(userId)) return;
      for (const chat of conversations) chat._rimUnreadCount = counts.get(String(chat.id)) || 0;
      this.renderList?.();
    } catch (error) {
      if (token === this.refreshToken && String(this.getUser?.()?.id ?? '') === String(userId)) {
        this.logger?.warn?.('chat.unread.refresh.failed', { message: conversationStateErrorMessage(error) });
      }
    }
  }

  async markActiveConversationRead(): Promise<boolean> {
    const user = this.getUser?.();
    const conversation = this.getActiveConversation?.();
    if (!user?.id || !conversation?.id) return false;
    // E2E message IDs and read cursors are device-local. The legacy plaintext
    // read-state table rejects those IDs under its message-membership RLS rule.
    if (conversation.is_secret === true || conversation.e2e_mode === 'required') return false;
    const messages = this.getMessages?.() || [];
    if (!messages.length) return false;
    const latest = messages.reduce<ConversationStateMessage | null>((best, row) => {
      if (!best) return row;
      const delta = timestampValue(row.created_at) - timestampValue(best.created_at);
      return delta > 0 || (delta === 0 && String(row.id) > String(best.id)) ? row : best;
    }, null);
    if (!latest?.id || !latest.created_at) return false;
    const conversationKey = String(user.id) + ':' + String(conversation.id);
    if (this.lastMarkedMessageByConversation.get(conversationKey) === String(latest.id)) return true;
    const result = await this.repository.markRead({
      user_id: user.id,
      conversation_id: conversation.id,
      last_read_message_id: latest.id,
      last_read_at: latest.created_at
    });
    if (String(this.getUser?.()?.id ?? '') !== String(user.id)
      || String(this.getActiveConversation?.()?.id ?? '') !== String(conversation.id)) return false;
    if (!result.ok) {
      this.logger?.warn?.('chat.read_state.write.failed', { message: result.error?.message, conversationId: conversation.id });
      return false;
    }
    this.lastMarkedMessageByConversation.set(conversationKey, String(latest.id));
    conversation._rimUnreadCount = 0;
    this.renderList?.();
    return true;
  }

  async applyMessageEvent(payload: ConversationStateMessagePayload, expectedUserId: string | null = null): Promise<void> {
    const userId = String(expectedUserId ?? this.getUser?.()?.id ?? '');
    if (!userId || String(this.getUser?.()?.id ?? '') !== userId) return;
    const event = String(payload?.eventType || payload?.event || '').toUpperCase();
    const message = event === 'DELETE' ? payload?.old : payload?.new;
    if (!message?.conversation_id) return;
    const rows = this.getConversations?.() || [];
    const chat = rows.find(row => row?._rimEntityKind !== 'channel' && row?.type !== 'channel' && String(row.id) === String(message.conversation_id));
    if (!chat) return;
    // Server-side legacy message events are not the source of truth for
    // device-local E2E conversations. Their decrypted preview is maintained
    // by the local E2E/outbox projection instead.
    if (chat.is_secret === true || chat.e2e_mode === 'required') return;

    if (event === 'INSERT') {
      applyLatestMessage(chat, {
        ...message,
        created_at: message.created_at || new Date().toISOString()
      });
      if (String(message.sender_id) !== String(this.getUser?.()?.id) && String(this.getActiveConversation?.()?.id) !== String(chat.id)) {
        chat._rimUnreadCount = (Number(chat._rimUnreadCount) || 0) + 1;
      }
    } else if (event === 'UPDATE' || event === 'DELETE') {
      const knownLatest = chat._rimLastMessageId
        ? String(chat._rimLastMessageId) === String(message.id)
        : (!chat._rimLastMessageAt && !chat.last_message_at) || timestampValue(message.created_at) >= conversationActivityTime(chat as ConversationSummary);
      if (knownLatest && event === 'UPDATE') chat._rimLastMessagePreview = messagePreview(message);
      if (knownLatest && event === 'DELETE') {
        if (typeof this.repository.getLatestMessage !== 'function') return;
        const latest = resultValue(await this.repository.getLatestMessage(chat.id), null);
        if (String(this.getUser?.()?.id ?? '') !== userId
          || !(this.getConversations?.() || []).some(row => String(row.id) === String(chat.id))) return;
        chat._rimLastMessageAt = latest?.created_at || null;
        chat._rimLastMessageCreatedAt = latest?.created_at || null;
        chat._rimLastMessageId = latest?.id || null;
        chat._rimLastMessageSenderId = latest?.sender_id || null;
        chat._rimLastMessageRead = false;
        chat._rimLastMessagePreview = latest ? messagePreview(latest) : '';
      }
    }
    if (String(this.getUser?.()?.id ?? '') !== userId) return;
    this.sort();
    this.renderList?.();
  }

  async startRealtime(): Promise<void> {
    const user = this.getUser?.();
    const client = this.client;
    if (!user?.id || !client) return;
    const userId = String(user.id);
    if (this.startedForUser === userId && this.messageChannel && this.readStateChannel) return;
    const sequence = ++this.realtimeSequence;
    await this.stopRealtime({ preserveSequence: true });
    if (sequence !== this.realtimeSequence || String(this.getUser?.()?.id ?? '') !== userId) return;

    this.startedForUser = userId;
    this.messageChannel = client.channel('rim-conversation-projection-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages' }, payload => {
        if (sequence !== this.realtimeSequence || this.startedForUser !== userId
          || String(this.getUser?.()?.id ?? '') !== userId) return;
        this.applyMessageEvent(payload as ConversationStateMessagePayload, userId).catch(error => this.logger?.warn?.('chat.list.realtime.failed', { message: conversationStateErrorMessage(error) }));
      })
      .subscribe();
    // Sidebar read ticks depend on the peer's cursor, not only this
    // account's cursor. Subscribe to visible read-state changes and locally
    // accept only conversations in the current membership projection.
    // Supabase Realtime still applies the table's RLS policies.
    this.readStateChannel = client.channel('rim-conversation-read-cursor-' + userId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_read_state' }, payload => {
        if (sequence !== this.realtimeSequence || this.startedForUser !== userId
          || String(this.getUser?.()?.id ?? '') !== userId) return;
        const readPayload = payload as ConversationStateReadStatePayload;
        const row = readPayload?.new || readPayload?.old;
        const conversationId = row?.conversation_id;
        if (!conversationId) return;
        const knownConversation = (this.getConversations?.() || []).some(chat =>
          chat?._rimEntityKind !== 'channel' && chat?.type !== 'channel'
          && String(chat?.id ?? '') === String(conversationId)
        );
        if (!knownConversation) return;
        if (String(row?.user_id ?? '') === userId) {
          this.refreshUnread([conversationId]).catch(error => this.logger?.warn?.('chat.unread.realtime.failed', { message: conversationStateErrorMessage(error) }));
        }
        this.hydrateActivity([conversationId]).catch(error => this.logger?.warn?.('chat.preview.read_receipt.failed', { message: conversationStateErrorMessage(error) }));
      })
      .subscribe();
  }
  async stopRealtime({ preserveSequence = false }: { preserveSequence?: boolean } = {}): Promise<void> {
    if (!preserveSequence) this.realtimeSequence++;
    this.refreshToken++;
    this.activityRefreshToken++;
    const channels = [this.messageChannel, this.readStateChannel].filter((channel): channel is ConversationStateRealtimeChannel => Boolean(channel));
    this.messageChannel = null;
    this.readStateChannel = null;
    this.startedForUser = null;
    await Promise.all(channels.map(async channel => {
      try { if (this.client?.removeChannel) await this.client.removeChannel(channel); }
      catch (error) { this.logger?.warn?.('chat.list.realtime.dispose.failed', { message: conversationStateErrorMessage(error) }); }
    }));
  }
}

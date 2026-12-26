/**
 * Owns conversation-scoped typing broadcast and peer presence status text.
 * Sequence guards prevent stale Realtime handlers from writing into a newer chat.
 */

export interface PresenceUser { readonly id: string | number }
export interface PresenceConversation {
  readonly id?: string | number | null;
  readonly type?: 'direct' | 'group' | 'channel' | string;
}
export interface PresenceQueryResult { readonly data: unknown; readonly error: Error | null }
export interface PresenceQuery extends PromiseLike<PresenceQueryResult> {
  select(columns?: string): PresenceQuery;
  eq(column: string, value: unknown): PresenceQuery;
  maybeSingle(): Promise<PresenceQueryResult>;
}
export type PresenceSendStatus = 'ok' | 'timed out' | 'error';
export interface PresenceChannel {
  on(event: string, filter: Record<string, unknown>, handler: (payload: unknown) => void): PresenceChannel;
  subscribe(callback?: (status: string) => void): PresenceChannel;
  send(payload: { readonly type: 'broadcast'; readonly event: 'typing'; readonly payload: { readonly user_id: string | number; readonly is_typing: boolean } }): Promise<PresenceSendStatus> | PresenceSendStatus;
}
export interface PresenceClient {
  from(table: string): PresenceQuery;
  channel(topic: string, options?: Record<string, unknown>): PresenceChannel;
  removeChannel(channel: PresenceChannel): Promise<unknown>;
}
export interface PresenceConnectionStatus { markReconnecting?(value: boolean): void }
export interface PresenceLogger {
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface TypingPresenceControllerOptions {
  readonly client?: PresenceClient | null;
  readonly getUser?: () => PresenceUser | null | undefined;
  readonly getActiveConversation?: () => PresenceConversation | null | undefined;
  readonly setStatus?: ((text: string) => void) | null;
  readonly connectionStatus?: PresenceConnectionStatus | null;
  readonly documentRef?: Pick<Document, 'getElementById'>;
  readonly logger?: PresenceLogger | null;
  readonly typingIdleMs?: number;
  readonly peerTypingHoldMs?: number;
  readonly sendThrottleMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Conversation-scoped typing and peer online-status controller. */
export class TypingPresenceController {
  declare client: PresenceClient | null | undefined;
  declare getUser: TypingPresenceControllerOptions['getUser'];
  declare getActiveConversation: TypingPresenceControllerOptions['getActiveConversation'];
  declare setStatus: (text: string) => void;
  declare connectionStatus: PresenceConnectionStatus | null | undefined;
  declare document: Pick<Document, 'getElementById'> | undefined;
  declare logger: PresenceLogger | null | undefined;
  declare typingIdleMs: number;
  declare peerTypingHoldMs: number;
  declare sendThrottleMs: number;
  declare bindSequence: number;
  declare activeConversationId: string | null;
  declare activeUserId: string | null;
  declare typingChannel: PresenceChannel | null;
  declare localTypingTimer: ReturnType<typeof setTimeout> | null;
  declare peerTypingTimer: ReturnType<typeof setTimeout> | null;
  declare typingSentAt: number;
  declare inputBound: boolean;
  declare disposed: boolean;
  declare inputHandler: (() => void) | null;
  declare blurHandler: (() => void) | null;

  constructor({
    client, getUser, getActiveConversation, setStatus = null, connectionStatus = null,
    documentRef = globalThis.document, logger = null, typingIdleMs = 1700,
    peerTypingHoldMs = 2600, sendThrottleMs = 700
  }: TypingPresenceControllerOptions = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.setStatus = setStatus || ((text: string) => {
      const node = documentRef?.getElementById?.('chatHeadStatus');
      if (node) node.textContent = String(text ?? '');
    });
    this.connectionStatus = connectionStatus;
    this.document = documentRef;
    this.logger = logger;
    this.typingIdleMs = typingIdleMs;
    this.peerTypingHoldMs = peerTypingHoldMs;
    this.sendThrottleMs = sendThrottleMs;
    this.bindSequence = 0;
    this.activeConversationId = null;
    this.activeUserId = null;
    this.typingChannel = null;
    this.localTypingTimer = null;
    this.peerTypingTimer = null;
    this.typingSentAt = 0;
    this.inputBound = false;
    this.disposed = false;
    this.inputHandler = null;
    this.blurHandler = null;
  }

  #conversationMatches(conversationId: string | number | null | undefined): boolean {
    return String(this.activeConversationId || '') === String(conversationId || '');
  }

  #identityMatches(userId: string): boolean {
    return this.activeUserId === userId && String(this.getUser?.()?.id ?? '') === userId;
  }

  #clearTimers(): void {
    if (this.localTypingTimer) clearTimeout(this.localTypingTimer);
    if (this.peerTypingTimer) clearTimeout(this.peerTypingTimer);
    this.localTypingTimer = null;
    this.peerTypingTimer = null;
  }

  async unbind(): Promise<void> {
    const sequence = ++this.bindSequence;
    this.sendTyping(false);
    try { this.setStatus(''); } catch { /* detached status node */ }
    this.activeConversationId = null;
    this.activeUserId = null;
    this.#clearTimers();
    const channel = this.typingChannel;
    this.typingChannel = null;
    if (channel && this.client?.removeChannel) {
      try { await this.client.removeChannel(channel); }
      catch (error: unknown) { this.logger?.warn?.('typing.channel.remove.failed', { message: errorMessage(error) }); }
    }
    if (sequence === this.bindSequence) this.connectionStatus?.markReconnecting?.(false);
  }

  async bind(conversation: PresenceConversation | null | undefined): Promise<boolean> {
    if (this.disposed) return false;
    const user = this.getUser?.();
    if (!this.client || typeof this.client.removeChannel !== 'function' || user?.id === undefined || user.id === null || String(user.id).trim() === '' || !conversation?.id) {
      await this.unbind();
      return false;
    }
    const userId = String(user.id);
    const conversationId = String(conversation.id);
    if (this.#conversationMatches(conversationId) && this.activeUserId === userId && this.typingChannel) return true;

    const sequence = ++this.bindSequence;
    this.sendTyping(false);
    try { this.setStatus(''); } catch { /* detached status node */ }
    this.activeConversationId = null;
    this.activeUserId = null;
    this.#clearTimers();
    this.typingSentAt = 0;
    await this.#replaceChannel(null);
    if (sequence !== this.bindSequence) return false;

    this.activeConversationId = conversationId;
    this.activeUserId = userId;
    this.connectionStatus?.markReconnecting?.(true);
    if (conversation.type === 'direct') {
      await this.refreshPeerPresence(conversation, sequence);
      if (sequence !== this.bindSequence || !this.#conversationMatches(conversationId) || !this.#identityMatches(userId)) return false;
    }

    let channel: PresenceChannel | null = null;
    try {
      channel = this.client.channel(`rim-typing-${conversationId}`, {
        config: { broadcast: { self: false } }
      });
      if (!channel || typeof channel.on !== 'function' || typeof channel.subscribe !== 'function' || typeof channel.send !== 'function') {
        throw new Error('Realtime channel does not expose the required subscription API.');
      }
      channel.on('broadcast', { event: 'typing' }, (event: unknown) => {
        if (sequence !== this.bindSequence || !this.#conversationMatches(conversationId) || !this.#identityMatches(userId)) return;
        const envelope = isRecord(event) ? event : null;
        const payload = envelope && isRecord(envelope.payload) ? envelope.payload : null;
        const peerUserId = payload?.user_id;
        if (!payload || (typeof peerUserId !== 'string' && typeof peerUserId !== 'number')
          || String(peerUserId).trim() === '' || String(peerUserId) === userId
          || typeof payload.is_typing !== 'boolean') return;
        if (payload.is_typing) {
          this.setStatus('Печатает…');
          if (this.peerTypingTimer) clearTimeout(this.peerTypingTimer);
          this.peerTypingTimer = setTimeout(() => {
            if (sequence === this.bindSequence && this.#conversationMatches(conversationId) && this.#identityMatches(userId)) {
              void this.refreshPeerPresence(conversation, sequence);
            }
          }, this.peerTypingHoldMs);
        } else {
          void this.refreshPeerPresence(conversation, sequence);
        }
      });
      channel.subscribe((status: string) => {
        if (sequence !== this.bindSequence || !this.#identityMatches(userId)) return;
        if (status === 'SUBSCRIBED') {
          this.connectionStatus?.markReconnecting?.(false);
          return;
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this.connectionStatus?.markReconnecting?.(true);
          this.logger?.warn?.('typing.channel.status', { status, conversationId });
        }
      });
    } catch (error: unknown) {
      if (channel && this.client?.removeChannel) {
        try { await this.client.removeChannel(channel); }
        catch (cleanupError: unknown) {
          this.logger?.warn?.('typing.channel.bind_cleanup.failed', { conversationId, message: errorMessage(cleanupError) });
        }
      }
      if (sequence === this.bindSequence && this.#conversationMatches(conversationId)) {
        this.activeConversationId = null;
        this.activeUserId = null;
        this.connectionStatus?.markReconnecting?.(false);
      }
      this.logger?.warn?.('typing.channel.bind.failed', { conversationId, message: errorMessage(error) });
      return false;
    }

    if (sequence !== this.bindSequence || !this.#conversationMatches(conversationId)) {
      try { await this.client.removeChannel?.(channel); } catch { /* stale channel cleanup */ }
      return false;
    }
    this.typingChannel = channel;
    return true;
  }

  async #replaceChannel(nextChannel: PresenceChannel | null): Promise<void> {
    const previous = this.typingChannel;
    this.typingChannel = nextChannel;
    if (previous && this.client?.removeChannel) {
      try { await this.client.removeChannel(previous); }
      catch (error: unknown) { this.logger?.warn?.('typing.channel.replace.failed', { message: errorMessage(error) }); }
    }
  }

  async refreshPeerPresence(conversation: PresenceConversation | null | undefined, sequence = this.bindSequence): Promise<void> {
    const user = this.getUser?.();
    if (!conversation?.id || conversation.type !== 'direct' || user?.id === undefined || user.id === null || !this.client) return;
    const userId = String(user.id);
    if (!this.#identityMatches(userId)) return;
    try {
      const members = await this.client.from('conversation_members').select('user_id').eq('conversation_id', conversation.id);
      if (members.error) throw members.error;
      if (sequence !== this.bindSequence || !this.#conversationMatches(conversation.id) || !this.#identityMatches(userId)) return;
      const rows = Array.isArray(members.data) ? members.data : [];
      const peer = rows.find(row => isRecord(row)
        && (typeof row.user_id === 'string' || typeof row.user_id === 'number')
        && String(row.user_id).trim() !== '' && String(row.user_id) !== userId);
      if (!peer || !isRecord(peer)) return;
      const profile = await this.client.from('profiles').select('last_seen_at,show_online,display_name,username')
        .eq('id', peer.user_id).maybeSingle();
      if (profile.error) throw profile.error;
      if (sequence !== this.bindSequence || !this.#conversationMatches(conversation.id) || !this.#identityMatches(userId)) return;
      const row = isRecord(profile.data) ? profile.data : null;
      const stamp = typeof row?.last_seen_at === 'string' ? row.last_seen_at : null;
      if (row?.show_online === false) {
        this.setStatus('Статус скрыт');
      } else if (stamp && Number.isFinite(Date.parse(stamp))) {
        this.setStatus('Был(а) в сети ' + new Date(stamp).toLocaleString('ru-RU', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        }));
      } else {
        this.setStatus('Давно не заходил(а)');
      }
    } catch (error: unknown) {
      this.logger?.warn?.('typing.peer.presence.failed', { message: errorMessage(error) });
    }
  }

  sendTyping(isTyping: boolean): void {
    if (!this.typingChannel || this.disposed || !this.activeUserId) return;
    const user = this.getUser?.();
    if (user?.id === undefined || user.id === null || String(user.id) !== this.activeUserId) return;
    const now = Date.now();
    if (isTyping && now - this.typingSentAt < this.sendThrottleMs) return;
    this.typingSentAt = now;
    try {
      const result = this.typingChannel.send?.({
        type: 'broadcast', event: 'typing', payload: { user_id: user.id, is_typing: !!isTyping }
      });
      Promise.resolve(result).then(status => {
        if (status === 'error' || status === 'timed out') {
          this.logger?.warn?.('typing.broadcast.failed', { conversationId: this.activeConversationId, status });
        }
      }).catch((error: unknown) => {
        this.logger?.warn?.('typing.broadcast.failed', {
          conversationId: this.activeConversationId, message: errorMessage(error)
        });
      });
    } catch (error: unknown) {
      this.logger?.warn?.('typing.broadcast.failed', {
        conversationId: this.activeConversationId, message: errorMessage(error)
      });
    }
  }

  bindInput(): void {
    if (this.inputBound || this.disposed) return;
    const input = this.document?.getElementById?.('messageInput');
    if (!input || !('value' in input) || typeof input.value !== 'string'
      || typeof input.addEventListener !== 'function' || typeof input.removeEventListener !== 'function') return;
    const inputElement = input as HTMLInputElement | HTMLTextAreaElement;
    this.inputBound = true;
    this.inputHandler = () => {
      const on = !!inputElement.value.trim();
      if (this.localTypingTimer) clearTimeout(this.localTypingTimer);
      this.localTypingTimer = null;
      this.sendTyping(on);
      if (on) this.localTypingTimer = setTimeout(() => {
        this.localTypingTimer = null;
        this.sendTyping(false);
      }, this.typingIdleMs);
    };
    this.blurHandler = () => {
      if (this.localTypingTimer) clearTimeout(this.localTypingTimer);
      this.localTypingTimer = null;
      this.sendTyping(false);
    };
    inputElement.addEventListener('input', this.inputHandler);
    inputElement.addEventListener('blur', this.blurHandler);
  }

  async dispose(): Promise<void> {
    this.sendTyping(false);
    this.disposed = true;
    const input = this.document?.getElementById?.('messageInput');
    if (input && typeof input.removeEventListener === 'function' && this.inputHandler) input.removeEventListener('input', this.inputHandler);
    if (input && typeof input.removeEventListener === 'function' && this.blurHandler) input.removeEventListener('blur', this.blurHandler);
    this.inputBound = false;
    this.inputHandler = null;
    this.blurHandler = null;
    await this.unbind();
  }
}

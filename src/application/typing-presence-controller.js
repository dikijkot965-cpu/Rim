/**
 * Owns conversation-scoped typing broadcast and peer presence status text.
 * Prevents stale channel handlers from writing into a newer active chat.
 * Read-receipt tick painting remains with ReadReceiptController / legacy helpers.
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class TypingPresenceController {
  constructor({
    client,
    getUser,
    getActiveConversation,
    setStatus = null,
    connectionStatus = null,
    documentRef = globalThis.document,
    logger = null,
    typingIdleMs = 1700,
    peerTypingHoldMs = 2600,
    sendThrottleMs = 700
  } = {}) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.setStatus = setStatus || ((text) => {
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

  #conversationMatches(conversationId) {
    return String(this.activeConversationId || '') === String(conversationId || '');
  }

  #identityMatches(userId) {
    return this.activeUserId === userId && String(this.getUser?.()?.id ?? '') === userId;
  }

  #clearTimers() {
    if (this.localTypingTimer) {
      clearTimeout(this.localTypingTimer);
      this.localTypingTimer = null;
    }
    if (this.peerTypingTimer) {
      clearTimeout(this.peerTypingTimer);
      this.peerTypingTimer = null;
    }
  }

  async unbind() {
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
      catch (error) { this.logger?.warn?.('typing.channel.remove.failed', { message: error?.message }); }
    }
    // removeChannel may be asynchronous. A newer bind owns the indicator now.
    if (sequence === this.bindSequence) {
      this.connectionStatus?.markReconnecting?.(false);
    }
  }

  async bind(conversation) {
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
    // Timers and throttle state belong to the previous conversation. A recent
    // typing event in chat A must not suppress the first event in chat B.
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

    let channel = null;
    try {
      channel = this.client.channel(`rim-typing-${conversationId}`, {
        config: { broadcast: { self: false } }
      });
      if (!channel || typeof channel.on !== 'function' || typeof channel.subscribe !== 'function' || typeof channel.send !== 'function') {
        throw new Error('Realtime channel does not expose the required subscription API.');
      }

      channel.on('broadcast', { event: 'typing' }, event => {
        if (sequence !== this.bindSequence || !this.#conversationMatches(conversationId) || !this.#identityMatches(userId)) return;
        const payload = isRecord(event) && isRecord(event.payload) ? event.payload : null;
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

      channel.subscribe((status) => {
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
    } catch (error) {
      if (channel && this.client?.removeChannel) {
        try { await this.client.removeChannel(channel); }
        catch (cleanupError) {
          this.logger?.warn?.('typing.channel.bind_cleanup.failed', {
            conversationId,
            message: cleanupError?.message || String(cleanupError)
          });
        }
      }
      if (sequence === this.bindSequence && this.#conversationMatches(conversationId)) {
        this.activeConversationId = null;
        this.activeUserId = null;
        this.connectionStatus?.markReconnecting?.(false);
      }
      this.logger?.warn?.('typing.channel.bind.failed', {
        conversationId,
        message: error?.message || String(error)
      });
      return false;
    }

    if (sequence !== this.bindSequence || !this.#conversationMatches(conversationId)) {
      try { await this.client.removeChannel(channel); } catch { /* ignore */ }
      return false;
    }

    this.typingChannel = channel;
    return true;
  }

  async #replaceChannel(nextChannel) {
    const previous = this.typingChannel;
    this.typingChannel = nextChannel;
    if (previous && this.client?.removeChannel) {
      try { await this.client.removeChannel(previous); }
      catch (error) { this.logger?.warn?.('typing.channel.replace.failed', { message: error?.message }); }
    }
  }

  async refreshPeerPresence(conversation, sequence = this.bindSequence) {
    const user = this.getUser?.();
    if (!conversation?.id || conversation.type !== 'direct' || !user?.id) return;

    try {
      const members = await this.client
        .from('conversation_members')
        .select('user_id')
        .eq('conversation_id', conversation.id);
      if (members.error) throw members.error;
      if (sequence !== this.bindSequence || !this.#conversationMatches(conversation.id) || !this.#identityMatches(userId)) return;

      const rows = Array.isArray(members.data) ? members.data : [];
      const peer = rows.find(row => isRecord(row)
        && (typeof row.user_id === 'string' || typeof row.user_id === 'number')
        && String(row.user_id).trim() !== '' && String(row.user_id) !== userId);
      if (!peer || !isRecord(peer)) return;

      const profile = await this.client
        .from('profiles')
        .select('last_seen_at,show_online,display_name,username')
        .eq('id', peer.user_id)
        .maybeSingle();
      if (profile.error) throw profile.error;
      if (sequence !== this.bindSequence || !this.#conversationMatches(conversation.id) || !this.#identityMatches(userId)) return;

      const row = isRecord(profile.data) ? profile.data : null;
      const stamp = typeof row?.last_seen_at === 'string' ? row.last_seen_at : null;
      const visible = row?.show_online !== false;
      if (!visible) {
        this.setStatus('Статус скрыт');
        return;
      }
      if (stamp && Number.isFinite(Date.parse(stamp))) {
        const text = 'Был(а) в сети ' + new Date(stamp).toLocaleString('ru-RU', {
          day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
        });
        this.setStatus(text);
      } else {
        this.setStatus('Давно не заходил(а)');
      }
    } catch (error) {
      this.logger?.warn?.('typing.peer.presence.failed', { message: error?.message });
    }
  }

  sendTyping(isTyping) {
    if (!this.typingChannel || this.disposed || !this.activeUserId) return;
    const user = this.getUser?.();
    if (user?.id === undefined || user.id === null || String(user.id) !== this.activeUserId) return;
    const now = Date.now();
    if (isTyping && now - this.typingSentAt < this.sendThrottleMs) return;
    this.typingSentAt = now;
    try {
      const result = this.typingChannel.send?.({
        type: 'broadcast',
        event: 'typing',
        payload: { user_id: user.id, is_typing: !!isTyping }
      });
      // Realtime adapters may return a Promise or a thenable; neither a
      // synchronous transport exception nor an asynchronous rejection should
      // interrupt the message composer.
      Promise.resolve(result).then(status => {
        if (status === 'error' || status === 'timed out') {
          this.logger?.warn?.('typing.broadcast.failed', { conversationId: this.activeConversationId, status });
        }
      }).catch(error => {
        this.logger?.warn?.('typing.broadcast.failed', {
          conversationId: this.activeConversationId,
          message: error?.message || String(error)
        });
      });
    } catch (error) {
      this.logger?.warn?.('typing.broadcast.failed', {
        conversationId: this.activeConversationId,
        message: error?.message || String(error)
      });
    }
  }

  bindInput() {
    if (this.inputBound || this.disposed) return;
    const input = this.document?.getElementById?.('messageInput');
    if (!input || !('value' in input) || typeof input.value !== 'string'
      || typeof input.addEventListener !== 'function' || typeof input.removeEventListener !== 'function') return;

    this.inputBound = true;
    this.inputHandler = () => {
      const on = !!input.value.trim();
      if (this.localTypingTimer) clearTimeout(this.localTypingTimer);
      this.localTypingTimer = null;
      this.sendTyping(on);
      if (on) {
        this.localTypingTimer = setTimeout(() => {
          this.localTypingTimer = null;
          this.sendTyping(false);
        }, this.typingIdleMs);
      }
    };
    this.blurHandler = () => {
      if (this.localTypingTimer) clearTimeout(this.localTypingTimer);
      this.localTypingTimer = null;
      this.sendTyping(false);
    };
    input.addEventListener('input', this.inputHandler);
    input.addEventListener('blur', this.blurHandler);
  }

  async dispose() {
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

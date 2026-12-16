/**
 * Owns outgoing read-receipt ticks and the active conversation read-state subscription.
 * DOM classes and visual styling remain compatible with the existing messenger UI.
 */
export function latestPeerReadTimestamp(rows) {
  return (rows || []).reduce((latest, row) => {
    if (!row?.last_read_at) return latest;
    const value = new Date(row.last_read_at).getTime();
    return Number.isFinite(value) && (latest === null || value > latest) ? value : latest;
  }, null);
}

export function isOwnMessage(message, userId) {
  return userId != null && String(message?.sender_id) === String(userId);
}

export function isMessageRead(message, peerReadAt, enabled = true) {
  if (!enabled || peerReadAt === null || peerReadAt === undefined) return false;
  const timestamp = new Date(message?.created_at || 0).getTime();
  return Number.isFinite(timestamp) && peerReadAt >= timestamp;
}

export class ReadReceiptController {
  constructor({ client, getUser, getActiveConversation, getMessages, getPreferences, logger }) {
    this.client = client;
    this.getUser = getUser;
    this.getActiveConversation = getActiveConversation;
    this.getMessages = getMessages;
    this.getPreferences = getPreferences || (() => ({}));
    this.logger = logger;
    this.channel = null;
    this.conversationId = null;
    this.boundUserId = null;
    this.bindSequence = 0;
    this.renderSequence = 0;
    this.lastPeerReadAt = null;
    this.disposed = false;
    if (typeof document !== 'undefined' && !document.getElementById('rim-read-receipt-style')) {
      const style = document.createElement('style');
      style.id = 'rim-read-receipt-style';
      style.textContent = '.rim-send-check{display:inline-block;margin-left:5px;color:var(--gold,#c9a45d);font-size:12px;font-weight:800;letter-spacing:-2px}';
      document.head?.append(style);
    }
  }

  isReadReceiptsEnabled() {
    try { return this.getPreferences?.()?.showRead !== false; }
    catch { return true; }
  }

  async getPeerReadAt(conversationId) {
    const user = this.getUser?.();
    if (!user?.id || !conversationId) return null;
    const { data, error } = await this.client.from('conversation_read_state')
      .select('last_read_at')
      .eq('conversation_id', conversationId)
      .neq('user_id', user.id);
    if (error) throw error;
    return latestPeerReadTimestamp(data);
  }

  applyTicks(peerReadAt = this.lastPeerReadAt) {
    const user = this.getUser?.();
    if (!user?.id) return;
    const enabled = this.isReadReceiptsEnabled();
    try {
      this.window?.__rimMessageListRenderer?.setDeliveryContext?.({
        peerReadAt,
        receiptsEnabled: enabled
      });
    } catch { /* optional */ }
    const messages = this.getMessages?.() || [];
    for (const message of messages) {
      // The legacy conversation_read_state table is not an E2E receipt channel.
      // Never present its timestamps as receipts for device-local encrypted rows.
      if (message?._rimLocalOnly || !isOwnMessage(message, user.id)) continue;
      const element = document.querySelector(`.message[data-id="${CSS.escape(String(message.id))}"]`);
      const meta = element?.querySelector('.message-meta');
      if (!meta) continue;
      let tick = meta.querySelector('.rim-send-check');
      if (!tick) {
        tick = document.createElement('span');
        tick.className = 'rim-send-check';
        tick.textContent = '✓';
        tick.title = 'Отправлено';
        meta.append(tick);
      }
      const read = isMessageRead(message, peerReadAt, enabled);
      tick.textContent = read ? '✓✓' : '✓';
      tick.title = read ? 'Прочитано' : 'Отправлено';
      tick.setAttribute('aria-label', tick.title);
      // Remove the former duplicate tick emitted by the retired renderer wrapper.
      meta.querySelector('.rim-read-check')?.remove();
    }
  }

  async render() {
    const sequence = ++this.renderSequence;
    this.applyTicks(null);
    const conversation = this.getActiveConversation?.();
    if (!conversation?.id || !this.isReadReceiptsEnabled()) return;
    // A single read cursor cannot prove that every member of a group has read a message.
    if (conversation.type === 'group' || conversation.type === 'channel') {
      this.lastPeerReadAt = null;
      this.applyTicks(null);
      return;
    }
    const userId = String(this.getUser?.()?.id ?? '');
    try {
      const peerReadAt = await this.getPeerReadAt(conversation.id);
      if (sequence !== this.renderSequence
        || String(this.getUser?.()?.id ?? '') !== userId
        || String(this.getActiveConversation?.()?.id) !== String(conversation.id)) return;
      this.lastPeerReadAt = peerReadAt;
      this.applyTicks(peerReadAt);
    } catch (error) {
      if (sequence !== this.renderSequence) return;
      this.logger?.warn?.('chat.read_receipts.refresh.failed', { message: error?.message, conversationId: conversation.id });
    }
  }

  async bind(conversationId) {
    const id = conversationId == null ? null : String(conversationId);
    const userId = String(this.getUser?.()?.id ?? '');
    if (!this.isReadReceiptsEnabled() || !id || !userId || this.disposed) {
      await this.unbind();
      return;
    }
    if (id === this.conversationId && userId === this.boundUserId && this.channel) {
      await this.render();
      return;
    }
    const sequence = ++this.bindSequence;
    ++this.renderSequence;
    const previous = this.channel;
    this.channel = null;
    this.conversationId = null;
    this.boundUserId = null;
    this.lastPeerReadAt = null;
    if (previous) {
      try { await this.client.removeChannel(previous); }
      catch (error) { this.logger?.warn?.('chat.read_receipts.unsubscribe.failed', { message: error?.message }); }
    }
    if (sequence !== this.bindSequence || !id || this.disposed) return;
    this.conversationId = id;
    this.boundUserId = userId;
    try {
      const channel = this.client.channel(`rim-read-receipts-${id}`)
        .on('postgres_changes', {
          event: '*', schema: 'public', table: 'conversation_read_state',
          filter: `conversation_id=eq.${id}`
        }, async () => {
          if (sequence !== this.bindSequence || this.conversationId !== id
            || this.boundUserId !== userId
            || String(this.getUser?.()?.id ?? '') !== userId) return;
          await this.render();
        })
        .subscribe();
      if (sequence !== this.bindSequence) {
        try { await this.client.removeChannel(channel); } catch { /* stale subscription */ }
        return;
      }
      this.channel = channel;
      await this.render();
    } catch (error) {
      if (sequence !== this.bindSequence) return;
      this.logger?.warn?.('chat.read_receipts.subscribe.failed', { message: error?.message, conversationId: id });
    }
  }

  async unbind() {
    ++this.bindSequence;
    ++this.renderSequence;
    const channel = this.channel;
    this.channel = null;
    this.conversationId = null;
    this.lastPeerReadAt = null;
    if (channel) {
      try { await this.client.removeChannel(channel); }
      catch (error) { this.logger?.warn?.('chat.read_receipts.unsubscribe.failed', { message: error?.message }); }
    }
  }

  async dispose() {
    this.disposed = true;
    await this.unbind();
  }
}

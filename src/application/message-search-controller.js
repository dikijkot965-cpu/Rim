import { escapeHtml } from '../core/html.js';

/** Searches one conversation; E2E plaintext matching stays on the current device. */
export class MessageSearchController {
  constructor({ repository, e2eMessageStore = null, getConversation, timeline, documentRef = globalThis.document, windowRef = globalThis.window, logger = null } = {}) {
    this.repository = repository;
    this.e2eMessageStore = e2eMessageStore;
    this.getConversation = getConversation;
    this.timeline = timeline;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.root = null;
    this.sequence = 0;
    this.timer = null;
    this.disposed = false;
  }

  open() {
    if (this.disposed) return;
    const conversation = this.getConversation?.();
    if (!conversation?.id) { this.window?.toast?.('Сначала открой переписку.'); return; }
    this.close();
    const root = this.document.createElement('section');
    root.className = 'rim-chat-search';
    root.innerHTML = `<div class="rim-chat-search-backdrop" data-rim-search-close="1"></div>
      <div class="rim-chat-search-panel" role="dialog" aria-modal="true" aria-label="Поиск по переписке">
        <header><b>Поиск по переписке</b><button type="button" class="icon-btn" data-rim-search-close="1" aria-label="Закрыть">×</button></header>
        <input class="field" id="rimConversationSearchInput" maxlength="100" autocomplete="off" placeholder="Найти сообщение…">
        <div class="rim-chat-search-hint">Поиск ограничен текущей перепиской. В секретных чатах поиск выполняется локально на устройстве.</div>
        <div class="rim-chat-search-results" id="rimConversationSearchResults"><div class="empty-state">Введите минимум два символа.</div></div>
      </div>`;
    this.document.body.append(root);
    this.root = root;
    root.addEventListener('click', event => {
      if (event.target?.closest?.('[data-rim-search-close]')) this.close();
      const hit = event.target?.closest?.('[data-rim-search-hit]');
      if (hit) void this.openHit(hit.dataset.rimSearchHit);
    });
    const input = root.querySelector('#rimConversationSearchInput');
    input?.addEventListener('input', () => this.schedule());
    input?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); this.schedule(0); } });
    input?.focus?.();
  }

  schedule(delay = 300) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.run(); }, delay);
  }

  async run() {
    if (this.disposed || !this.root) return;
    const sequence = ++this.sequence;
    const query = String(this.root.querySelector('#rimConversationSearchInput')?.value || '').trim();
    const out = this.root.querySelector('#rimConversationSearchResults');
    if (!out) return;
    if (query.length < 2) { out.innerHTML = '<div class="empty-state">Введите минимум два символа.</div>'; return; }
    out.innerHTML = '<div class="notice">Поиск…</div>';
    const conversation = this.getConversation?.();
    if (!conversation?.id) { out.innerHTML = '<div class="notice">Переписка уже закрыта.</div>'; return; }
    const conversationId = String(conversation.id);
    try {
      const protectedScope = conversation.is_secret === true || conversation.e2e_mode === 'required';
      let rows = [];
      if (protectedScope) {
        if (typeof this.e2eMessageStore?.searchConversation !== 'function') throw new Error('Локальный поиск E2E-истории недоступен.');
        rows = await this.e2eMessageStore.searchConversation(conversation.id, query, { limit: 30 });
      } else {
        const result = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!result.ok) throw result.error;
        rows = result.value || [];
      }
      if (sequence !== this.sequence || !this.root || String(this.getConversation?.()?.id ?? '') !== conversationId) return;
      out.innerHTML = rows.length ? rows.map(row => {
        const id = row.id || row.messageId;
        const createdAt = row.created_at || new Date(row.timestamp || Date.now()).toISOString();
        return '<button type="button" class="rim-chat-search-hit" data-rim-search-hit="' + escapeHtml(id) + '"><span>' +
          escapeHtml(new Date(createdAt).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })) +
          '</span><b>' + escapeHtml(row.body || 'Вложение') + '</b></button>';
      }).join('') : '<div class="empty-state">Совпадений не найдено.</div>';
    } catch (error) {
      if (sequence !== this.sequence || !this.root || String(this.getConversation?.()?.id ?? '') !== conversationId) return;
      this.logger?.warn?.('messages.search.failed', { message: error?.message || String(error) });
      out.innerHTML = `<div class="notice">${escapeHtml(error?.message || error)}</div>`;
    }
  }

  async openHit(messageId) {
    const conversation = this.getConversation?.();
    if (!conversation?.id || !messageId || !this.root) return;
    const sequence = this.sequence;
    const conversationId = String(conversation.id);
    const query = String(this.root.querySelector?.('#rimConversationSearchInput')?.value || '').trim();
    const protectedScope = conversation.is_secret === true || conversation.e2e_mode === 'required';
    try {
      let target;
      if (protectedScope) {
        const rows = await this.e2eMessageStore?.searchConversation?.(conversation.id, query, { limit: 500 }) || [];
        const match = rows.find(item => String(item.messageId || item.id) === String(messageId));
        if (match) target = {
          id: String(match.messageId || match.id),
          conversation_id: String(match.conversationId || conversation.id),
          created_at: new Date(Number(match.timestamp || Date.now())).toISOString(),
          _rimLocalOnly: true
        };
      } else {
        const results = await this.repository.searchInConversation(conversation.id, query, { limit: 30 });
        if (!results.ok) throw results.error || new Error('Не удалось открыть найденное сообщение.');
        target = (results.value || []).find(item => String(item.id) === String(messageId));
      }
      if (sequence !== this.sequence || !this.root || String(this.getConversation?.()?.id ?? '') !== conversationId) return;
      if (!target) { this.window?.toast?.('Сообщение больше недоступно в локальной истории.'); return; }
      await this.timeline.loadAround(target);
      if (sequence !== this.sequence || !this.root || String(this.getConversation?.()?.id ?? '') !== conversationId) return;
      this.close();
      const selector = `.message[data-id="${this.window?.CSS?.escape ? this.window.CSS.escape(messageId) : String(messageId).replace(/[^a-zA-Z0-9_-]/g, '')}"]`;
      const node = this.document.querySelector(selector);
      node?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      node?.classList?.add('rim-search-hit-active');
      setTimeout(() => node?.classList?.remove('rim-search-hit-active'), 2200);
    } catch (error) {
      if (sequence !== this.sequence || !this.root || String(this.getConversation?.()?.id ?? '') !== conversationId) return;
      this.logger?.warn?.('messages.search.open_hit.failed', { message: error?.message || String(error) });
      this.window?.toast?.(error?.message || 'Не удалось перейти к сообщению.');
    }
  }

  close() {
    this.sequence += 1;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.root?.remove?.();
    this.root = null;
  }

  dispose() { this.disposed = true; this.close(); }
}

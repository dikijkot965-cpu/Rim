export class FavoritesWorkspace {
  constructor({ db, getUser, writer, logger, documentRef = globalThis.document, windowRef = globalThis.window }) { this.db = db; this.getUser = getUser; this.writer = writer; this.logger = logger; this.document = documentRef; this.window = windowRef; this.root = null; this.tab = 'notes'; this.loadSequence = 0; }
  mount() {
    if (!this.root) { this.root = this.document.createElement('div'); this.root.id = 'rimFavoritesWorkspace'; this.root.className = 'rim-workspace-overlay'; this.document.body.append(this.root); }
    this.renderShell(); this.openTab('notes');
  }
  renderShell() {
    this.root.innerHTML = `<section class="rim-favorites-app"><header class="rim-favorites-head"><div><div class="rim-favorites-kicker">ЛИЧНОЕ ПРОСТРАНСТВО</div><h1>⭐ Избранное</h1><p>Сохранённое, документы и пересланные сюда сообщения</p></div><button class="icon-btn" data-close aria-label="Закрыть">×</button></header><nav class="rim-favorites-tabs"><button data-tab="notes" class="active">Заметки</button><button data-tab="writer">Lite Writer</button><button data-tab="messages">Сообщения из РИМа</button></nav><main class="rim-favorites-content" id="rimFavoritesContent"><div class="loading">Загрузка…</div></main></section>`;
    this.root.querySelector('[data-close]').addEventListener('click', () => this.close());
    this.root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => this.openTab(b.dataset.tab)));
  }
  close({ restoreChatList = true } = {}) {
    this.loadSequence += 1;
    this.root?.remove();
    this.root = null;
    if (!restoreChatList) return;

    // Favorites is a full-screen overlay above the mobile chat shell. Closing
    // it must return to the conversation list, not expose the stale chat pane.
    const chatWindow = this.document?.getElementById?.('chatWindow');
    const sidebar = this.document?.getElementById?.('sidebar');
    const mobileShellWasOpen = chatWindow?.classList?.contains?.('mobile-active')
      || sidebar?.classList?.contains?.('mobile-hidden');
    if (mobileShellWasOpen) {
      chatWindow?.classList?.remove?.('open', 'mobile-active');
      sidebar?.classList?.remove?.('mobile-hidden');
    }
  }
  async openTab(tab) {
    const sequence = ++this.loadSequence;
    this.tab = tab; this.root?.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    const out = this.root?.querySelector('#rimFavoritesContent'); if (!out) return;
    if (tab === 'writer') { out.innerHTML = `<div class="rim-writer-launch"><div class="rim-writer-launch-icon">✒</div><h2>Lite Writer</h2><p>Полноэкранный текстовый редактор. Панель инструментов доступна по отдельной кнопке внутри редактора.</p><button class="primary-btn" id="rimLaunchWriter">Открыть редактор</button></div>`; out.querySelector('#rimLaunchWriter').addEventListener('click', () => { this.close({ restoreChatList: false }); if (typeof this.window?.rimOpenWriter === 'function') this.window.rimOpenWriter(); else this.logger.warn('writer.not.available'); }); return; }
    const user = this.getUser(); if (!user) { out.textContent = 'Войдите в аккаунт.'; return; }
    const userId = String(user.id);
    out.innerHTML = '<div class="loading">Загрузка…</div>';
    const types = tab === 'notes' ? ['text','link'] : ['message'];
    let response;
    try {
      response = await this.db.from('rim_favorite_items').select('id,item_type,title,body,metadata,created_at')
        .eq('user_id', userId).in('item_type', types).order('created_at', { ascending: false }).limit(200);
    } catch (error) {
      if (sequence !== this.loadSequence || this.tab !== tab || !this.root || String(this.getUser?.()?.id ?? '') !== userId) return;
      this.logger?.error?.('favorites.load.exception', error);
      out.textContent = 'Не удалось загрузить материалы. Повторите попытку.';
      return;
    }
    if (sequence !== this.loadSequence || this.tab !== tab || !this.root || String(this.getUser?.()?.id ?? '') !== userId) return;
    const { data, error } = response || {};
    if (error) { this.logger?.error?.('favorites.load.failed', error); out.textContent = 'Не удалось загрузить материалы. Повторите попытку.'; return; }
    if (tab === 'notes') this.renderNotes(out, data || [], userId); else this.renderMessages(out, data || [], userId);
  }
  renderNotes(out, rows, userId = String(this.getUser?.()?.id ?? '')) {
    out.innerHTML = `<form class="rim-favorite-note-form"><input class="field" name="title" maxlength="160" placeholder="Название заметки"><textarea class="field" name="body" rows="4" maxlength="20000" placeholder="Текст заметки или ссылка"></textarea><button class="primary-btn">＋ Сохранить заметку</button></form><div class="rim-favorite-items">${rows.map(x => `<article class="rim-favorite-item"><header><b>${this.escape(x.title || 'Заметка')}</b><time>${new Date(x.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(x.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(x.id)}">Удалить</button></article>`).join('') || '<div class="empty-state">Заметок пока нет.</div>'}</div>`;
    out.querySelector('form').addEventListener('submit', async e => { e.preventDefault(); if (!userId || String(this.getUser?.()?.id ?? '') !== userId) return; const fd = new FormData(e.currentTarget); const body = String(fd.get('body') || '').trim(); if (!body) return; const activeUser = this.getUser(); if (!activeUser?.id) return; const userId = String(activeUser.id); const { error } = await this.db.from('rim_favorite_items').insert({ user_id: userId, item_type: /^https?:\/\//i.test(body) ? 'link' : 'text', title: String(fd.get('title') || '').trim() || 'Заметка', body, metadata: {} }); if (error) { this.logger?.error?.('favorites.save.failed', error); alert('Не удалось сохранить заметку.'); return; } if (this.tab === 'notes' && String(this.getUser?.()?.id ?? '') === userId) await this.openTab('notes'); });
    out.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', async () => { if (!userId || String(this.getUser?.()?.id ?? '') !== userId || !confirm('Удалить заметку?')) return; const activeUser = this.getUser(); if (!activeUser?.id) return; const userId = String(activeUser.id); const { error } = await this.db.from('rim_favorite_items').delete().eq('id', b.dataset.delete).eq('user_id', userId); if (error) { this.logger?.error?.('favorites.delete.failed', error); alert('Не удалось удалить заметку.'); return; } if (this.tab === 'notes' && String(this.getUser?.()?.id ?? '') === userId) await this.openTab('notes'); }));
  }
  renderMessages(out, rows, userId = String(this.getUser?.()?.id ?? '')) {
    out.innerHTML = `<div class="rim-favorite-items">${rows.map(x => `<article class="rim-favorite-item"><header><b>${this.escape(x.title || 'Сохранённое сообщение')}</b><time>${new Date(x.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(x.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(x.id)}">Убрать из избранного</button></article>`).join('') || '<div class="empty-state">Здесь появятся сообщения, которые вы сохраните из переписок.</div>'}</div>`;
    out.querySelectorAll('[data-delete]').forEach(b => b.addEventListener('click', async () => { if (!userId || String(this.getUser?.()?.id ?? '') !== userId) return; const { error } = await this.db.from('rim_favorite_items').delete().eq('id', b.dataset.delete).eq('user_id', userId); if (error) { this.logger?.error?.('favorites.message.delete.failed', error); return; } if (this.tab === 'messages' && String(this.getUser?.()?.id ?? '') === userId) await this.openTab('messages'); }));
  }
  async saveMessage(message) {
    const user = this.getUser(); if (!user || !message?.id) return;
    const { error } = await this.db.from('rim_favorite_items').insert({ user_id: user.id, item_type: 'message', title: 'Сообщение из РИМа', body: message.body || '', metadata: { message_id: message.id, conversation_id: message.conversation_id, sender_id: message.sender_id, created_at: message.created_at } });
    if (error) { this.logger?.error?.('favorites.message.save.failed', error); alert('Не удалось сохранить сообщение.'); return; }
    alert('Сообщение сохранено в Избранное.');
  }
  escape(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
}

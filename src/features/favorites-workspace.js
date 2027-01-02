export class FavoritesWorkspace {
  constructor({ db, getUser, writer, logger, documentRef = globalThis.document, windowRef = globalThis.window }) {
    this.db = db;
    this.getUser = getUser;
    this.writer = writer;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
    this.root = null;
    this.tab = 'notes';
    this.loadSequence = 0;
  }

  mount() {
    if (!this.root) {
      this.root = this.document.createElement('div');
      this.root.id = 'rimFavoritesWorkspace';
      this.root.className = 'rim-workspace-overlay';
      this.document.body.append(this.root);
    }
    this.renderShell();
    void this.openTab('notes');
  }

  renderShell() {
    this.root.innerHTML = `<section class="rim-favorites-app"><header class="rim-favorites-head"><div><div class="rim-favorites-kicker">ЛИЧНОЕ ПРОСТРАНСТВО</div><h1>⭐ Избранное</h1><p>Сохранённое, документы и пересланные сюда сообщения</p></div><button class="icon-btn" data-close aria-label="Закрыть">×</button></header><nav class="rim-favorites-tabs"><button data-tab="notes" class="active">Заметки</button><button data-tab="writer">Lite Writer</button><button data-tab="messages">Сообщения из РИМа</button></nav><main class="rim-favorites-content" id="rimFavoritesContent"><div class="loading">Загрузка…</div></main></section>`;
    this.root.querySelector('[data-close]').addEventListener('click', () => this.close());
    this.root.querySelectorAll('[data-tab]').forEach(button => {
      button.addEventListener('click', () => void this.openTab(button.dataset.tab));
    });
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

  #isCurrentUser(userId) {
    try {
      return Boolean(userId) && String(this.getUser?.()?.id ?? '') === String(userId);
    } catch {
      return false;
    }
  }

  #logError(event, error) {
    try { this.logger?.error?.(event, error); } catch { /* logging must not mask the operation failure */ }
  }

  #alert(message) {
    try {
      if (typeof this.window?.alert === 'function') this.window.alert(message);
      else globalThis.alert?.(message);
    } catch { /* the host may disable modal dialogs */ }
  }

  #confirm(message) {
    try {
      if (typeof this.window?.confirm === 'function') return this.window.confirm(message) === true;
      return globalThis.confirm?.(message) === true;
    } catch {
      return false;
    }
  }

  async #deleteItem(button, userId, { tab, eventName, confirmMessage = null, alertOnError = false }) {
    if (!this.#isCurrentUser(userId)) return false;
    if (confirmMessage && !this.#confirm(confirmMessage)) return false;
    try {
      const { error } = await this.db.from('rim_favorite_items')
        .delete().eq('id', button?.dataset?.delete).eq('user_id', userId);
      if (error) throw error;
      if (this.tab === tab && this.#isCurrentUser(userId)) await this.openTab(tab);
      return true;
    } catch (error) {
      this.#logError(eventName, error);
      if (alertOnError) this.#alert('Не удалось удалить материал.');
      return false;
    }
  }

  async openTab(tab) {
    const allowedTabs = new Set(['notes', 'writer', 'messages']);
    if (!allowedTabs.has(tab)) tab = 'notes';
    const sequence = ++this.loadSequence;
    this.tab = tab;
    this.root?.querySelectorAll('[data-tab]').forEach(button => {
      button.classList.toggle('active', button.dataset.tab === tab);
    });
    const out = this.root?.querySelector('#rimFavoritesContent');
    if (!out) return;

    if (tab === 'writer') {
      out.innerHTML = `<div class="rim-writer-launch"><div class="rim-writer-launch-icon">✒</div><h2>Lite Writer</h2><p>Полноэкранный текстовый редактор. Панель инструментов доступна по отдельной кнопке внутри редактора.</p><button class="primary-btn" id="rimLaunchWriter">Открыть редактор</button></div>`;
      out.querySelector('#rimLaunchWriter').addEventListener('click', async () => {
        this.close({ restoreChatList: false });
        try {
          if (typeof this.writer === 'function') await this.writer();
          else if (typeof this.window?.rimOpenWriter === 'function') await this.window.rimOpenWriter();
          else {
            this.logger?.warn?.('writer.not.available');
            this.#alert('Lite Writer временно недоступен.');
          }
        } catch (error) {
          this.#logError('favorites.writer.open.failed', error);
          this.#alert('Не удалось открыть Lite Writer.');
        }
      });
      return;
    }

    const user = this.getUser?.();
    if (!user?.id) {
      out.textContent = 'Войдите в аккаунт.';
      return;
    }
    const userId = String(user.id);
    out.innerHTML = '<div class="loading">Загрузка…</div>';
    const types = tab === 'notes' ? ['text', 'link'] : ['message'];
    let response;
    try {
      response = await this.db.from('rim_favorite_items').select('id,item_type,title,body,metadata,created_at')
        .eq('user_id', userId).in('item_type', types).order('created_at', { ascending: false }).limit(200);
    } catch (error) {
      if (sequence !== this.loadSequence || this.tab !== tab || !this.root || !this.#isCurrentUser(userId)) return;
      this.#logError('favorites.load.exception', error);
      out.textContent = 'Не удалось загрузить материалы. Повторите попытку.';
      return;
    }
    if (sequence !== this.loadSequence || this.tab !== tab || !this.root || !this.#isCurrentUser(userId)) return;
    const { data, error } = response || {};
    if (error) {
      this.#logError('favorites.load.failed', error);
      out.textContent = 'Не удалось загрузить материалы. Повторите попытку.';
      return;
    }
    if (tab === 'notes') this.renderNotes(out, data || [], userId);
    else this.renderMessages(out, data || [], userId);
  }

  renderNotes(out, rows, userId = String(this.getUser?.()?.id ?? '')) {
    out.innerHTML = `<form class="rim-favorite-note-form"><input class="field" name="title" maxlength="160" placeholder="Название заметки"><textarea class="field" name="body" rows="4" maxlength="20000" placeholder="Текст заметки или ссылка"></textarea><button class="primary-btn">＋ Сохранить заметку</button></form><div class="rim-favorite-items">${rows.map(item => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || 'Заметка')}</b><time>${new Date(item.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(item.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">Удалить</button></article>`).join('') || '<div class="empty-state">Заметок пока нет.</div>'}</div>`;
    out.querySelector('form').addEventListener('submit', async event => {
      event.preventDefault();
      if (!this.#isCurrentUser(userId)) return;
      const form = event.currentTarget;
      const data = new FormData(form);
      const body = String(data.get('body') || '').trim();
      if (!body) return;
      const activeUserId = String(this.getUser?.()?.id ?? '');
      if (!activeUserId || activeUserId !== userId) return;
      const submit = form.querySelector('button[type="submit"], button:not([type])');
      if (submit?.disabled) return;
      if (submit) submit.disabled = true;
      try {
        const { error } = await this.db.from('rim_favorite_items').insert({
          user_id: activeUserId,
          item_type: /^https?:\/\//i.test(body) ? 'link' : 'text',
          title: String(data.get('title') || '').trim() || 'Заметка',
          body,
          metadata: {}
        });
        if (error) throw error;
        if (this.tab === 'notes' && this.#isCurrentUser(userId)) await this.openTab('notes');
      } catch (error) {
        this.#logError('favorites.save.failed', error);
        this.#alert('Не удалось сохранить заметку.');
      } finally {
        if (submit?.isConnected) submit.disabled = false;
      }
    });
    out.querySelectorAll('[data-delete]').forEach(button => {
      button.addEventListener('click', () => void this.#deleteItem(button, userId, {
        tab: 'notes',
        eventName: 'favorites.delete.failed',
        confirmMessage: 'Удалить заметку?',
        alertOnError: true
      }));
    });
  }

  renderMessages(out, rows, userId = String(this.getUser?.()?.id ?? '')) {
    out.innerHTML = `<div class="rim-favorite-items">${rows.map(item => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || 'Сохранённое сообщение')}</b><time>${new Date(item.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(item.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">Убрать из избранного</button></article>`).join('') || '<div class="empty-state">Здесь появятся сообщения, которые вы сохраните из переписок.</div>'}</div>`;
    out.querySelectorAll('[data-delete]').forEach(button => {
      button.addEventListener('click', () => void this.#deleteItem(button, userId, {
        tab: 'messages',
        eventName: 'favorites.message.delete.failed'
      }));
    });
  }

  async saveMessage(message) {
    const user = this.getUser?.();
    if (!user?.id || !message?.id) return false;
    try {
      const { error } = await this.db.from('rim_favorite_items').insert({
        user_id: user.id,
        item_type: 'message',
        title: 'Сообщение из РИМа',
        body: message.body || '',
        metadata: {
          message_id: message.id,
          conversation_id: message.conversation_id,
          sender_id: message.sender_id,
          created_at: message.created_at
        }
      });
      if (error) throw error;
      this.#alert('Сообщение сохранено в Избранное.');
      return true;
    } catch (error) {
      this.#logError('favorites.message.save.failed', error);
      this.#alert('Не удалось сохранить сообщение.');
      return false;
    }
  }

  escape(value) {
    return String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[character]));
  }
}

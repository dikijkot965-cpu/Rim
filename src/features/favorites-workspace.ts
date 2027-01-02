export type FavoritesTab = 'notes' | 'writer' | 'messages';

export interface FavoritesUser {
  readonly id: string | number;
}

export interface FavoritesMessage {
  readonly id: string | number;
  readonly body?: string | null;
  readonly conversation_id?: string | number | null;
  readonly sender_id?: string | number | null;
  readonly created_at?: string | null;
}

export interface FavoritesRow {
  readonly id: string | number;
  readonly item_type: 'text' | 'link' | 'message';
  readonly title?: string | null;
  readonly body?: string | null;
  readonly metadata?: Record<string, unknown> | null;
  readonly created_at: string;
}

export interface FavoritesDatabaseResponse {
  readonly data?: unknown;
  readonly error?: unknown | null;
}

export interface FavoritesQuery extends PromiseLike<FavoritesDatabaseResponse> {
  select(columns: string): FavoritesQuery;
  eq(column: string, value: unknown): FavoritesQuery;
  in(column: string, values: readonly unknown[]): FavoritesQuery;
  order(column: string, options: { readonly ascending: boolean }): FavoritesQuery;
  limit(count: number): FavoritesQuery;
  insert(values: Record<string, unknown>): FavoritesQuery;
  delete(): FavoritesQuery;
}

export interface FavoritesClient {
  from(table: 'rim_favorite_items'): FavoritesQuery;
}

export interface FavoritesLogger {
  error?(event: string, error: unknown): unknown;
  warn?(event: string, details?: Record<string, unknown>): unknown;
}

export interface FavoritesWindow {
  alert?(message: string): unknown;
  confirm?(message: string): boolean;
  rimOpenWriter?: () => unknown | PromiseLike<unknown>;
}

export interface FavoritesWorkspaceOptions {
  readonly db?: FavoritesClient | null;
  readonly getUser?: () => FavoritesUser | null | undefined;
  readonly writer?: (() => unknown | PromiseLike<unknown>) | null;
  readonly logger?: FavoritesLogger | null;
  readonly documentRef?: Document;
  readonly windowRef?: FavoritesWindow;
}

interface FavoritesDeleteOptions {
  readonly tab: FavoritesTab;
  readonly eventName: string;
  readonly confirmMessage?: string | null;
  readonly alertOnError?: boolean;
}

const htmlEscapes: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export class FavoritesWorkspace {
  private readonly db: FavoritesClient | null | undefined;
  private readonly getUser: FavoritesWorkspaceOptions['getUser'];
  private readonly writer: FavoritesWorkspaceOptions['writer'];
  private readonly logger: FavoritesLogger | null | undefined;
  private readonly document: Document;
  private readonly window: FavoritesWindow;
  private root: HTMLDivElement | null = null;
  private tab: FavoritesTab = 'notes';
  private loadSequence = 0;

  constructor({
    db,
    getUser,
    writer,
    logger,
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as FavoritesWindow
  }: FavoritesWorkspaceOptions = {}) {
    this.db = db;
    this.getUser = getUser;
    this.writer = writer;
    this.logger = logger;
    this.document = documentRef;
    this.window = windowRef;
  }

  mount(): void {
    if (!this.root) {
      this.root = this.document.createElement('div');
      this.root.id = 'rimFavoritesWorkspace';
      this.root.className = 'rim-workspace-overlay';
      this.document.body.append(this.root);
    }
    this.renderShell();
    void this.openTab('notes');
  }

  renderShell(): void {
    const root = this.root;
    if (!root) return;
    root.innerHTML = `<section class="rim-favorites-app"><header class="rim-favorites-head"><div><div class="rim-favorites-kicker">ЛИЧНОЕ ПРОСТРАНСТВО</div><h1>⭐ Избранное</h1><p>Сохранённое, документы и пересланные сюда сообщения</p></div><button class="icon-btn" data-close aria-label="Закрыть">×</button></header><nav class="rim-favorites-tabs"><button data-tab="notes" class="active">Заметки</button><button data-tab="writer">Lite Writer</button><button data-tab="messages">Сообщения из РИМа</button></nav><main class="rim-favorites-content" id="rimFavoritesContent"><div class="loading">Загрузка…</div></main></section>`;
    root.querySelector<HTMLButtonElement>('[data-close]')?.addEventListener('click', () => this.close());
    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
      button.addEventListener('click', () => void this.openTab(button.dataset.tab || 'notes'));
    });
  }

  close({ restoreChatList = true }: { readonly restoreChatList?: boolean } = {}): void {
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

  private isCurrentUser(userId: string): boolean {
    try {
      return Boolean(userId) && String(this.getUser?.()?.id ?? '') === String(userId);
    } catch {
      return false;
    }
  }

  private logError(event: string, error: unknown): void {
    try { this.logger?.error?.(event, error); } catch { /* logging must not mask the operation failure */ }
  }

  private alert(message: string): void {
    try {
      if (typeof this.window?.alert === 'function') this.window.alert(message);
      else globalThis.alert?.(message);
    } catch { /* the host may disable modal dialogs */ }
  }

  private confirm(message: string): boolean {
    try {
      if (typeof this.window?.confirm === 'function') return this.window.confirm(message) === true;
      return globalThis.confirm?.(message) === true;
    } catch {
      return false;
    }
  }

  private async deleteItem(
    button: HTMLButtonElement,
    userId: string,
    { tab, eventName, confirmMessage = null, alertOnError = false }: FavoritesDeleteOptions
  ): Promise<boolean> {
    if (!this.isCurrentUser(userId)) return false;
    if (confirmMessage && !this.confirm(confirmMessage)) return false;
    try {
      const { error } = await this.db!.from('rim_favorite_items')
        .delete().eq('id', button?.dataset?.delete).eq('user_id', userId);
      if (error) throw error;
      if (this.tab === tab && this.isCurrentUser(userId)) await this.openTab(tab);
      return true;
    } catch (error) {
      this.logError(eventName, error);
      if (alertOnError) this.alert('Не удалось удалить материал.');
      return false;
    }
  }

  async openTab(tab: string): Promise<void> {
    const allowedTabs = new Set<FavoritesTab>(['notes', 'writer', 'messages']);
    const activeTab: FavoritesTab = allowedTabs.has(tab as FavoritesTab) ? tab as FavoritesTab : 'notes';
    const sequence = ++this.loadSequence;
    this.tab = activeTab;
    this.root?.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
      button.classList.toggle('active', button.dataset.tab === activeTab);
    });
    const out = this.root?.querySelector<HTMLElement>('#rimFavoritesContent');
    if (!out) return;

    if (activeTab === 'writer') {
      out.innerHTML = `<div class="rim-writer-launch"><div class="rim-writer-launch-icon">✒</div><h2>Lite Writer</h2><p>Полноэкранный текстовый редактор. Панель инструментов доступна по отдельной кнопке внутри редактора.</p><button class="primary-btn" id="rimLaunchWriter">Открыть редактор</button></div>`;
      out.querySelector<HTMLButtonElement>('#rimLaunchWriter')?.addEventListener('click', async () => {
        this.close({ restoreChatList: false });
        try {
          if (typeof this.writer === 'function') await this.writer();
          else if (typeof this.window?.rimOpenWriter === 'function') await this.window.rimOpenWriter();
          else {
            this.logger?.warn?.('writer.not.available');
            this.alert('Lite Writer временно недоступен.');
          }
        } catch (error) {
          this.logError('favorites.writer.open.failed', error);
          this.alert('Не удалось открыть Lite Writer.');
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
    const types: readonly string[] = activeTab === 'notes' ? ['text', 'link'] : ['message'];
    let response: FavoritesDatabaseResponse;
    try {
      response = await this.db!.from('rim_favorite_items').select('id,item_type,title,body,metadata,created_at')
        .eq('user_id', userId).in('item_type', types).order('created_at', { ascending: false }).limit(200);
    } catch (error) {
      if (sequence !== this.loadSequence || this.tab !== activeTab || !this.root || !this.isCurrentUser(userId)) return;
      this.logError('favorites.load.exception', error);
      out.textContent = 'Не удалось загрузить материалы. Повторите попытку.';
      return;
    }
    if (sequence !== this.loadSequence || this.tab !== activeTab || !this.root || !this.isCurrentUser(userId)) return;
    const { data, error } = response || {};
    if (error) {
      this.logError('favorites.load.failed', error);
      out.textContent = 'Не удалось загрузить материалы. Повторите попытку.';
      return;
    }
    const rows = Array.isArray(data) ? data as FavoritesRow[] : [];
    if (activeTab === 'notes') this.renderNotes(out, rows, userId);
    else this.renderMessages(out, rows, userId);
  }

  renderNotes(out: HTMLElement, rows: FavoritesRow[], userId = String(this.getUser?.()?.id ?? '')): void {
    out.innerHTML = `<form class="rim-favorite-note-form"><input class="field" name="title" maxlength="160" placeholder="Название заметки"><textarea class="field" name="body" rows="4" maxlength="20000" placeholder="Текст заметки или ссылка"></textarea><button class="primary-btn">＋ Сохранить заметку</button></form><div class="rim-favorite-items">${rows.map(item => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || 'Заметка')}</b><time>${new Date(item.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(item.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">Удалить</button></article>`).join('') || '<div class="empty-state">Заметок пока нет.</div>'}</div>`;
    const form = out.querySelector('form') as HTMLFormElement;
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!this.isCurrentUser(userId)) return;
      const activeForm = event.currentTarget as HTMLFormElement;
      const data = new FormData(activeForm);
      const body = String(data.get('body') || '').trim();
      if (!body) return;
      const activeUserId = String(this.getUser?.()?.id ?? '');
      if (!activeUserId || activeUserId !== userId) return;
      const submit = activeForm.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])');
      if (submit?.disabled) return;
      if (submit) submit.disabled = true;
      try {
        const { error } = await this.db!.from('rim_favorite_items').insert({
          user_id: activeUserId,
          item_type: /^https?:\/\//i.test(body) ? 'link' : 'text',
          title: String(data.get('title') || '').trim() || 'Заметка',
          body,
          metadata: {}
        });
        if (error) throw error;
        if (this.tab === 'notes' && this.isCurrentUser(userId)) await this.openTab('notes');
      } catch (error) {
        this.logError('favorites.save.failed', error);
        this.alert('Не удалось сохранить заметку.');
      } finally {
        if (submit?.isConnected) submit.disabled = false;
      }
    });
    out.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach(button => {
      button.addEventListener('click', () => this.deleteItem(button, userId, {
        tab: 'notes',
        eventName: 'favorites.delete.failed',
        confirmMessage: 'Удалить заметку?',
        alertOnError: true
      }));
    });
  }

  renderMessages(out: HTMLElement, rows: FavoritesRow[], userId = String(this.getUser?.()?.id ?? '')): void {
    out.innerHTML = `<div class="rim-favorite-items">${rows.map(item => `<article class="rim-favorite-item"><header><b>${this.escape(item.title || 'Сохранённое сообщение')}</b><time>${new Date(item.created_at).toLocaleString('ru-RU')}</time></header><div>${this.escape(item.body || '')}</div><button class="action-btn danger-btn" data-delete="${this.escape(item.id)}">Убрать из избранного</button></article>`).join('') || '<div class="empty-state">Здесь появятся сообщения, которые вы сохраните из переписок.</div>'}</div>`;
    out.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach(button => {
      button.addEventListener('click', () => this.deleteItem(button, userId, {
        tab: 'messages',
        eventName: 'favorites.message.delete.failed'
      }));
    });
  }

  async saveMessage(message: FavoritesMessage): Promise<boolean> {
    const user = this.getUser?.();
    if (!user?.id || !message?.id) return false;
    try {
      const { error } = await this.db!.from('rim_favorite_items').insert({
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
      this.alert('Сообщение сохранено в Избранное.');
      return true;
    } catch (error) {
      this.logError('favorites.message.save.failed', error);
      this.alert('Не удалось сохранить сообщение.');
      return false;
    }
  }

  escape(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, character => htmlEscapes[character] ?? character);
  }
}

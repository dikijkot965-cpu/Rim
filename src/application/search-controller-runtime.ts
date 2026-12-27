export interface SearchUser {
  id?: string | number | null;
}

export interface SearchWindow extends Window {
  __rimSearchKind?: string;
  fullPage?: (title: string, html: string) => HTMLElement | null | undefined;
  closePage?: () => void;
  findUserByName?: (username: string) => unknown;
  openChannel?: (channelId: string) => unknown;
  openConversation?: (conversationId: string) => unknown;
  rimJoinPublicGroup?: (groupId: string) => unknown;
}

export interface SearchLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}

export interface SearchControllerRuntimeOptions {
  client?: any;
  documentRef?: Document;
  windowRef?: SearchWindow | null;
  openPage?: ((title: string, html: string) => HTMLElement | null | undefined) | null;
  getUser?: () => SearchUser | null | undefined;
  logger?: SearchLogger | null;
}

/**
 * Global RIM search: users, public channels, public groups.
 * Preserves existing CSS classes and page chrome entry points.
 */
export class SearchController {
  private client: any;
  private document: Document;
  private window: SearchWindow | null | undefined;
  private openPage: (title: string, html: string) => HTMLElement | null | undefined;
  private getUser: () => SearchUser | null | undefined;
  private logger: SearchLogger | null;
  kind: string;
  private timer: ReturnType<typeof setTimeout> | null;
  private sequence: number;
  private disposed: boolean;
  private avatarUrlCache: Map<string, { url: string; expiresAt: number }>;
  private avatarUrlPending: Map<string, Promise<string>>;
  private boundResultsRoot: HTMLElement | null;
  private resultsClickHandler: (event: any) => void;
  private historyClickHandler: (event: any) => void;

  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    openPage = null,
    getUser = () => null,
    logger = null
  }: SearchControllerRuntimeOptions = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.openPage = openPage || ((title, html) => this.window?.fullPage?.(title, html));
    this.getUser = getUser;
    this.logger = logger;
    this.kind = 'all';
    this.timer = null;
    this.sequence = 0;
    this.disposed = false;
    this.avatarUrlCache = new Map();
    this.avatarUrlPending = new Map();
    this.boundResultsRoot = null;
    this.resultsClickHandler = event => this.#onResultsClick(event);
    this.historyClickHandler = event => this.#onHistoryClick(event);
  }

  open(): void {
    if (this.disposed) return;
    this.kind = 'all';
    const page = this.openPage(
      'Поиск в РИМе',
      `<input id="rimSearchInput" class="field" placeholder="Имя, @username, канал или сообщество">
       <div class="rim-search-tabs">
         <button type="button" class="action-btn active" data-rim-search-kind="all">Всё</button>
         <button type="button" class="action-btn" data-rim-search-kind="users">Люди</button>
         <button type="button" class="action-btn" data-rim-search-kind="messages">Сообщения</button>
         <button type="button" class="action-btn" data-rim-search-kind="channels">Каналы</button>
         <button type="button" class="action-btn" data-rim-search-kind="groups">Группы</button>
       </div>
       <div id="rimSearchHistory" class="rim-search-history" aria-label="История поиска"></div>
       <div id="rimSearchResults"><div class="empty-state">Начните вводить запрос.</div></div>`
    );
    if (page?.dataset) page.dataset.rimPageKind = 'search';
    this.document.getElementById('app')?.classList.add('rim-search-open');
    const input = this.document.getElementById('rimSearchInput') as HTMLInputElement | null;
    input?.addEventListener('input', () => this.schedule());
    input?.addEventListener('keydown', event => { if (event.key === 'Enter') this.saveHistory(input.value); });
    this.document.getElementById('rimSearchHistory')?.addEventListener?.('click', this.historyClickHandler);
    this.renderHistory();
    this.document.querySelectorAll<HTMLElement>('[data-rim-search-kind]').forEach(button => {
      button.addEventListener('click', () => this.setKind(button.dataset.rimSearchKind || 'all', button));
    });
  }

  currentUserId(): string | null {
    const id = this.getUser?.()?.id;
    return id == null ? null : String(id);
  }

  historyKey(): string { return `rim.search.history.v1:${this.currentUserId() || 'local'}`; }
  readHistory(): string[] {
    try { const rows = JSON.parse(this.window?.localStorage?.getItem(this.historyKey()) || '[]'); return Array.isArray(rows) ? rows.filter(x => typeof x === 'string').slice(0, 12) : []; }
    catch { return []; }
  }
  saveHistory(value: unknown): void {
    const query = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 64); if (query.length < 2) return;
    const rows = this.readHistory().filter(x => x.toLocaleLowerCase('ru') !== query.toLocaleLowerCase('ru')); rows.unshift(query);
    try { this.window?.localStorage?.setItem(this.historyKey(), JSON.stringify(rows.slice(0, 12))); this.renderHistory(); }
    catch (error) { this.logger?.warn?.('search.history.persist.failed', { message: error instanceof Error ? error.message : String(error) }); }
  }
  renderHistory(): void {
    const root = this.document?.getElementById?.('rimSearchHistory'); if (!root) return;
    const rows = this.readHistory();
    root.innerHTML = rows.length ? `<div class="feature-small">Недавние запросы</div><div class="rim-search-history-items">${rows.map(query => `<button type="button" class="action-btn" data-rim-search-history-query="${escapeHtml(query)}">${escapeHtml(query)}</button>`).join('')}</div>` : '';
  }
  #onHistoryClick(event: any): void {
    const button = event.target?.closest?.('[data-rim-search-history-query]'); if (!button) return;
    const query = button.getAttribute('data-rim-search-history-query') || ''; const input = this.document?.getElementById?.('rimSearchInput') as HTMLInputElement | null;
    if (input) input.value = query; this.saveHistory(query); void this.run();
  }

  setKind(kind: string, button: HTMLElement | null = null): void {
    this.kind = kind || 'all';
    if (this.window) this.window.__rimSearchKind = this.kind;
    this.document.querySelectorAll<HTMLElement>('.rim-search-tabs button').forEach(node => {
      node.classList.toggle('active', node === button || node.dataset?.rimSearchKind === this.kind);
    });
    this.schedule(0);
  }

  schedule(delay = 350): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.run(); }, delay);
  }

  async run(): Promise<void> {
    if (this.disposed) return;
    const sequence = ++this.sequence;
    const userId = this.currentUserId();
    const out = this.document.getElementById('rimSearchResults');
    if (!out) return;
    this.#bindResultsRoot(out);
    const q = String((this.document.getElementById('rimSearchInput') as HTMLInputElement | null)?.value || '')
      .trim()
      .replace(/^@/, '')
      .replace(/[\\%,._()]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 64);
    if (q.length < 2) {
      out.innerHTML = '<div class="empty-state">Введите не менее двух символов.</div>';
      return;
    }
    out.innerHTML = '<div class="notice">Поиск...</div>';
    try {
      const parts = [];
      if (this.kind === 'all' || this.kind === 'users') {
        parts.push(this.#searchUsers(q));
      } else {
        parts.push(Promise.resolve(''));
      }
      if (this.kind === 'all' || this.kind === 'messages') {
        parts.push(this.#searchMessages(q, userId));
      } else {
        parts.push(Promise.resolve(''));
      }
      if (this.kind === 'all' || this.kind === 'channels') {
        parts.push(this.#searchChannels(q));
      } else {
        parts.push(Promise.resolve(''));
      }
      if (this.kind === 'all' || this.kind === 'groups') {
        parts.push(this.#searchGroups(q));
      } else {
        parts.push(Promise.resolve(''));
      }
      const chunks = await Promise.all(parts);
      if (sequence !== this.sequence) return;
      if (this.currentUserId() !== userId) {
        out.innerHTML = '<div class="empty-state">Учётная запись изменилась. Повторите поиск.</div>';
        return;
      }
      const html = chunks.join('');
      out.innerHTML = html || '<div class="empty-state">Ничего не найдено.</div>';
    } catch (error) {
      if (sequence !== this.sequence) return;
      if (this.currentUserId() !== userId) {
        out.innerHTML = '<div class="empty-state">Учётная запись изменилась. Повторите поиск.</div>';
        return;
      }
      this.logger?.warn?.('search.failed', { message: error instanceof Error ? error.message : String(error) });
      out.innerHTML = `<div class="notice">Поиск недоступен: ${escapeHtml(error instanceof Error ? error.message : String(error))}</div>`;
    }
  }

  async #avatarUrl(path: unknown): Promise<string> {
    if (!path) return '';
    const storagePath = String(path);
    const userId = this.currentUserId();
    const key = `${userId || 'anonymous'}:${storagePath}`;
    const cached = this.avatarUrlCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
    const pending = this.avatarUrlPending.get(key);
    if (pending) return pending;

    const request = (async () => {
      try {
        const { data, error } = await this.client.storage.from('avatars').createSignedUrl(storagePath, 3600);
        const url = error ? '' : (data?.signedUrl || '');
        if (this.disposed || this.currentUserId() !== userId) return '';
        if (url) {
          // Keep the cache shorter than the signed URL lifetime to avoid using
          // an expired URL when a user returns to search later.
          if (this.avatarUrlCache.size >= 500) {
            const oldest = this.avatarUrlCache.keys().next().value;
            if (oldest !== undefined) this.avatarUrlCache.delete(oldest);
          }
          this.avatarUrlCache.set(key, { url, expiresAt: Date.now() + 55 * 60 * 1000 });
        }
        return url;
      } catch {
        return '';
      } finally {
        this.avatarUrlPending.delete(key);
      }
    })();
    this.avatarUrlPending.set(key, request);
    return request;
  }

  async #searchUsers(q: string): Promise<string> {
    const { data, error } = await this.client
      .from('profiles')
      .select('id,username,display_name,avatar_path,avatar_url')
      .or(`username.ilike.%${q}%,display_name.ilike.%${q}%`)
      .limit(15);
    if (error) throw error;
    const rows = await Promise.all((data || []).map(async (profile: any) => {
      let url = profile.avatar_url || '';
      if (profile.avatar_path) {
        const signedUrl = await this.#avatarUrl(profile.avatar_path);
        url = signedUrl || url;
      }
      const username = escapeHtml(profile.username || '');
      return `<div class="rim-search-result" data-rim-search-user="${username}">
        ${avatarMarkup(url, profile.display_name || profile.username)}
        <div><b>${escapeHtml(profile.display_name || profile.username)}</b>
        <div class="feature-small">@${username}</div></div></div>`;
    }));
    return rows.join('');
  }

  async #searchMessages(q: string, userId: string | null): Promise<string> {
    if (!userId || this.currentUserId() !== userId) return '';
    const memberships = await this.client.from('conversation_members').select('conversation_id').eq('user_id', userId).limit(500);
    if (this.currentUserId() !== userId) return '';
    if (memberships.error) throw memberships.error;
    const ids = [...new Set((memberships.data || []).map((row: any) => String(row.conversation_id)).filter(Boolean))].slice(0, 200);
    if (!ids.length) return '';
    const scopes = await this.client.from('conversations').select('id,type,title,e2e_mode,is_secret').in('id', ids);
    if (this.currentUserId() !== userId) return '';
    if (scopes.error) throw scopes.error;
    const allowed = (scopes.data || []).filter((row: any) => row.e2e_mode === 'off' && row.is_secret !== true && ['direct','group'].includes(row.type));
    if (!allowed.length) return '';
    const allowedIds = allowed.map((row: any) => String(row.id));
    const result = await this.client.from('chat_messages').select('id,conversation_id,body,created_at').in('conversation_id', allowedIds).ilike('body', '%' + q + '%').order('created_at', { ascending: false }).limit(25);
    if (this.currentUserId() !== userId) return '';
    if (result.error) throw result.error;
    const titles = new Map(allowed.map((row: any) => [String(row.id), row.title || (row.type === 'direct' ? 'Личный чат' : 'Группа')]));
    return (result.data || []).map((row: any) => '<button type="button" class="rim-search-result" data-rim-search-conversation="' + escapeHtml(row.conversation_id) + '"><b>' + escapeHtml(titles.get(String(row.conversation_id)) || 'Переписка') + '</b><span class="feature-small">' + escapeHtml(String(row.body || 'Вложение').slice(0, 180)) + '</span></button>').join('');
  }

  async #searchChannels(q: string): Promise<string> {
    const { data, error } = await this.client
      .from('channels')
      .select('id,title,username,description,avatar_path')
      .or(`title.ilike.%${q}%,username.ilike.%${q}%`)
      .limit(15);
    if (error) throw error;
    const rows = await Promise.all((data || []).map(async (channel: any) => {
      const id = escapeHtml(channel.id);
      const avatar = await this.#avatarUrl(channel.avatar_path);
      return `<div class="rim-search-result" data-rim-search-channel="${id}">
        ${avatarMarkup(avatar, channel.title)}
        <div><b>${escapeHtml(channel.title)}</b>
        <div class="feature-small">${channel.username ? '@' + escapeHtml(channel.username) : 'Канал'} · ${escapeHtml(channel.description || '')}</div></div></div>`;
    }));
    return rows.join('');
  }


  async #searchGroups(q: string): Promise<string> {
    const { data: groups, error } = await this.client
      .from('conversations')
      .select('id,title,avatar_path,is_private,e2e_mode,is_secret')
      .eq('type', 'group')
      .eq('is_private', false)
      .ilike('title', '%' + q + '%')
      .limit(15);
    if (error) throw error;
    const allowedGroups = (groups || []).filter((group: any) => group.e2e_mode === 'off' && group.is_secret !== true && group.is_private !== true);
    const rows = await Promise.all(allowedGroups.map(async (group: any) => {
      const id = escapeHtml(group.id);
      const avatar = await this.#avatarUrl(group.avatar_path);
      return `<div class="rim-search-result" data-rim-join-group="${id}" role="button" tabindex="0">
        ${avatarMarkup(avatar, group.title || 'Группа')}
        <div class="grow"><b>${escapeHtml(group.title || 'Группа')}</b>
        <div class="feature-small">Открытая группа · нажмите, чтобы вступить и открыть</div></div>
        <span class="action-btn" aria-hidden="true">Открыть</span></div>`;
    }));
    return rows.join('');
  }


  #bindResultsRoot(root: HTMLElement): void {
    if (this.boundResultsRoot === root) return;
    this.boundResultsRoot?.removeEventListener?.('click', this.resultsClickHandler);
    this.boundResultsRoot = root;
    root.addEventListener?.('click', this.resultsClickHandler);
  }

  #onResultsClick(event: any): void {
    const origin = event.target;
    const user = origin?.closest?.('[data-rim-search-user]');
    const channel = origin?.closest?.('[data-rim-search-channel]');
    const conversation = origin?.closest?.('[data-rim-search-conversation]');
    const group = origin?.closest?.('[data-rim-join-group]');
    const item = user || channel || conversation || group;
    if (!item || !this.boundResultsRoot?.contains?.(item)) return;
    event.preventDefault?.();
    const searchInput = this.document?.getElementById?.('rimSearchInput') as HTMLInputElement | null;
    this.saveHistory(searchInput?.value || '');
    if (user) {
      const username = user.getAttribute('data-rim-search-user');
      if (!username) return;
      this.window?.closePage?.();
      void this.window?.findUserByName?.(username);
    } else if (channel) {
      const id = channel.getAttribute('data-rim-search-channel');
      if (!id) return;
      this.window?.closePage?.();
      void this.window?.openChannel?.(id);
    } else if (conversation) {
      const id = conversation.getAttribute('data-rim-search-conversation');
      if (!id) return;
      this.window?.closePage?.();
      void this.window?.openConversation?.(id);
    } else if (group) {
      const id = group.getAttribute('data-rim-join-group');
      if (!id) return;
      this.window?.closePage?.();
      void this.window?.rimJoinPublicGroup?.(id);
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.boundResultsRoot?.removeEventListener?.('click', this.resultsClickHandler);
    this.boundResultsRoot = null;
    this.document?.getElementById?.('rimSearchHistory')?.removeEventListener('click', this.historyClickHandler);
    this.sequence += 1;
    this.avatarUrlCache.clear();
    this.avatarUrlPending.clear();
  }
}

function escapeHtml(value: unknown): string {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  };
  return String(value ?? '').replace(/[&<>"']/g, ch => entities[ch] || ch);
}

function avatarMarkup(url: string, title: unknown): string {
  if (url) {
    return `<div class="avatar"><img src="${escapeHtml(url)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit"></div>`;
  }
  const letter = escapeHtml(String(title || '?').trim().slice(0, 1).toUpperCase() || '?');
  return `<div class="avatar">${letter}</div>`;
}

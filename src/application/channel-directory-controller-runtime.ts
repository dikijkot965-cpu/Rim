import { escapeHtml } from '../core/html.js';
import { sanitizeChannelMediaUrl } from './channel-feed-input-policy.js';
import type {
  ChannelDirectoryControllerOptions,
  ChannelDirectoryLogger,
  ChannelDirectoryRecord,
  ChannelDirectoryRepository,
  ChannelDirectoryUser,
  ChannelDirectoryWindow,
  ChannelScope
} from './channel-directory-controller-contracts.ts';

const CHANNEL_SCOPE_ALL: ChannelScope = 'all';
const CHANNEL_SCOPE_SUBSCRIBED: ChannelScope = 'subscribed';

function safeCreatedDate(value: unknown): string {
  if (!value) return '';
  try {
    const date = new Date(value as string | number | Date);
    if (!Number.isFinite(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function normalizeIds(values: unknown): Set<string> {
  const source: unknown[] = values instanceof Set ? [...values] : Array.isArray(values) ? values : [];
  return new Set(source.filter(value => value !== null && value !== undefined).map(String));
}

function isChannelRecord(value: unknown): value is ChannelDirectoryRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (typeof record.id === 'string' || typeof record.id === 'number') && String(record.id).trim().length > 0;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (message) return String(message);
  }
  return fallback;
}

export function normalizeChannelScope(value: unknown): ChannelScope {
  return value === CHANNEL_SCOPE_SUBSCRIBED ? CHANNEL_SCOPE_SUBSCRIBED : CHANNEL_SCOPE_ALL;
}

export function renderChannelDirectoryRows(
  channels: unknown,
  subscribedIds: unknown,
  scope: unknown = CHANNEL_SCOPE_ALL,
  query: unknown = '',
  category: unknown = 'all'
): string {
  const subscribed = normalizeIds(subscribedIds);
  const term = String(query || '').trim().toLocaleLowerCase('ru');
  const selectedCategory = String(category || 'all');
  const source = Array.isArray(channels) ? channels.filter(isChannelRecord) : [];
  const rows = source.filter(channel => {
    return (normalizeChannelScope(scope) !== CHANNEL_SCOPE_SUBSCRIBED || subscribed.has(String(channel.id))) &&
      (selectedCategory === 'all' || String(channel.catalog_category || '') === selectedCategory) &&
      (!term || `${channel.title || ''} ${channel.username || ''} ${channel.description || ''} ${channel.catalog_category || ''}`.toLocaleLowerCase('ru').includes(term));
  });

  if (!rows.length) {
    const message = term ? 'По запросу ничего не найдено.' : normalizeChannelScope(scope) === CHANNEL_SCOPE_SUBSCRIBED
      ? 'Вы ещё не подписаны на каналы.' : 'Каналов пока нет.';
    return `<div class="empty-state rim-channel-empty">${message}</div>`;
  }

  return rows.map(channel => {
    const id = escapeHtml(channel.id);
    const isSubscribed = subscribed.has(String(channel.id));
    const isPublic = channel.is_public === true;
    const canOpen = isSubscribed || isPublic;
    const visibility = isPublic ? 'Публичный канал' : 'Закрытый канал';
    const username = channel.username ? `@${escapeHtml(channel.username)}` : '';
    const channelCategory = channel.catalog_category ? `<span class="rim-channel-category">${escapeHtml(channel.catalog_category)}</span>` : '';
    const action = isSubscribed
      ? `<button class="action-btn rim-channel-open" type="button" data-rim-channel-action="open" data-channel-id="${id}">Открыть</button>`
      : isPublic
        ? `<button class="primary-btn" type="button" data-rim-channel-action="join" data-channel-id="${id}">Подписаться</button>`
        : '<small class="rim-channel-invite">По приглашению</small>';
    let avatarUrl = '';
    try { avatarUrl = sanitizeChannelMediaUrl(channel.avatar_url); } catch { avatarUrl = ''; }
    const avatar = avatarUrl
      ? `<img src="${escapeHtml(avatarUrl)}" alt="" loading="lazy">`
      : `<span>${escapeHtml(String(channel.title || 'Канал').trim().slice(0, 1).toLocaleUpperCase('ru') || 'К')}</span>`;
    const created = safeCreatedDate(channel.created_at);
    const rowAction = canOpen
      ? `data-rim-channel-action="open" data-channel-id="${id}" tabindex="0"`
      : `data-channel-id="${id}" aria-disabled="true"`;
    return `<article class="rim-channel-row rim-channel-card" ${rowAction}><div class="rim-channel-avatar">${avatar}</div><div class="rim-channel-copy"><div class="rim-channel-title-line"><div class="rim-channel-name">${escapeHtml(channel.title || 'Канал')}</div>${isSubscribed ? '<span class="rim-channel-subscribed">✓ Подписка</span>' : ''}</div><div class="rim-channel-handle">${username || visibility}</div><div class="rim-channel-description">${escapeHtml(channel.description || 'Описание канала пока не добавлено.')}</div><div class="rim-channel-meta"><span>${visibility}</span>${channelCategory}${created ? `<span>Создан ${escapeHtml(created)}</span>` : ''}</div></div><div class="rim-channel-row-actions">${action}</div></article>`;
  }).join('');
}

/** Owns the channel-directory read model and its existing list/filter UI. */
export class ChannelDirectoryController {
  declare private readonly repository?: ChannelDirectoryRepository;
  declare private readonly getUser?: () => ChannelDirectoryUser | null | undefined;
  declare private readonly document?: Document;
  declare private readonly window?: ChannelDirectoryWindow;
  declare private readonly logger?: ChannelDirectoryLogger | null;
  declare scope: ChannelScope;
  declare query: string;
  declare category: string;
  declare channels: ChannelDirectoryRecord[];
  declare subscribedIds: Set<string>;
  declare requestSequence: number;
  declare private boundList: HTMLElement | null;
  declare private boundSearch: HTMLInputElement | null;
  declare private boundFilters: HTMLElement | null;
  declare private boundScopeSelect: HTMLSelectElement | null;
  declare private searchInputHandler: (event: Event) => void;
  declare private categoryClickHandler: (event: MouseEvent) => void;
  declare private scopeChangeHandler: (event: Event) => void;
  declare private listKeyHandler: (event: KeyboardEvent) => void;
  declare private listClickHandler: (event: MouseEvent) => void;

  constructor({
    repository,
    getUser,
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as ChannelDirectoryWindow,
    logger = null
  }: ChannelDirectoryControllerOptions = {}) {
    this.repository = repository;
    this.getUser = getUser;
    this.document = documentRef || undefined;
    this.window = windowRef as ChannelDirectoryWindow | null | undefined || undefined;
    this.logger = logger;
    this.scope = CHANNEL_SCOPE_ALL;
    this.query = '';
    this.category = 'all';
    this.channels = [];
    this.subscribedIds = new Set<string>();
    this.requestSequence = 0;
    this.boundList = null;
    this.boundSearch = null;
    this.boundFilters = null;
    this.boundScopeSelect = null;

    this.searchInputHandler = event => {
      const target = event.target as HTMLInputElement | null;
      this.query = String(target?.value ?? this.boundSearch?.value ?? '');
      this.render();
    };
    this.categoryClickHandler = event => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLElement>('[data-rim-channel-category]');
      if (!button || !this.boundFilters?.contains(button)) return;
      this.category = button.dataset.rimChannelCategory || 'all';
      this.render();
    };
    this.scopeChangeHandler = event => {
      const target = event.target as HTMLSelectElement | null;
      void this.setScope(target?.value);
    };
    this.listKeyHandler = event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const target = event.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>('.rim-channel-card[data-rim-channel-action="open"][data-channel-id]');
      if (!row || !this.boundList?.contains(row) || target?.closest('button')) return;
      event.preventDefault();
      const id = row.dataset.channelId;
      if (id) this.window?.openChannel?.(id);
    };
    this.listClickHandler = event => {
      const target = event.target as HTMLElement | null;
      const button = target?.closest<HTMLElement>('[data-rim-channel-action]');
      if (!button || !this.boundList?.contains(button)) return;
      const id = button.dataset.channelId;
      if (!id) return;
      if (button.dataset.rimChannelAction === 'open') this.window?.openChannel?.(id);
      else if (button.dataset.rimChannelAction === 'join') this.window?.rimJoinChannel?.(id);
    };
  }

  getList(): HTMLElement | null {
    return this.document?.getElementById('channelList') || null;
  }

  #bindFilterControls(search: HTMLInputElement, filters: HTMLElement, select: HTMLSelectElement): void {
    if (this.boundSearch !== search) {
      this.boundSearch?.removeEventListener('input', this.searchInputHandler);
      this.boundSearch = search;
      this.boundSearch.addEventListener('input', this.searchInputHandler);
    }
    if (this.boundFilters !== filters) {
      this.boundFilters?.removeEventListener('click', this.categoryClickHandler);
      this.boundFilters = filters;
      this.boundFilters.addEventListener('click', this.categoryClickHandler);
    }
    if (this.boundScopeSelect !== select) {
      this.boundScopeSelect?.removeEventListener('change', this.scopeChangeHandler);
      this.boundScopeSelect = select;
      this.boundScopeSelect.addEventListener('change', this.scopeChangeHandler);
    }
  }

  #unbindFilterControls(): void {
    this.boundSearch?.removeEventListener('input', this.searchInputHandler);
    this.boundFilters?.removeEventListener('click', this.categoryClickHandler);
    this.boundScopeSelect?.removeEventListener('change', this.scopeChangeHandler);
    this.boundSearch = null;
    this.boundFilters = null;
    this.boundScopeSelect = null;
  }

  ensureFilterControl(): HTMLSelectElement | null {
    const doc = this.document;
    const section = doc?.getElementById('channelsSection');
    const list = this.getList();
    if (!doc || !section || !list) return null;
    let search = doc.getElementById('rimChannelSearch') as HTMLInputElement | null;
    if (!search) {
      search = doc.createElement('input');
      search.id = 'rimChannelSearch';
      search.className = 'field rim-channel-search';
      search.type = 'search';
      search.placeholder = 'Найти канал по названию или описанию';
      section.insertBefore(search, list);
    }
    let filters = doc.getElementById('rimChannelCategoryFilters');
    if (!filters) {
      filters = doc.createElement('div');
      filters.id = 'rimChannelCategoryFilters';
      filters.className = 'rim-channel-category-filters';
      filters.setAttribute?.('aria-label', 'Категории каналов');
      section.insertBefore(filters, list);
    }
    let select = doc.getElementById('rimChannelScope') as HTMLSelectElement | null;
    if (!select) {
      select = doc.createElement('select');
      select.id = 'rimChannelScope';
      select.className = 'field rim-channel-subscribe-select';
      select.innerHTML = '<option value="all">Все доступные каналы</option><option value="subscribed">Только мои подписки</option>';
      section.insertBefore(select, list);
    }
    this.#bindFilterControls(search, filters, select);
    select.value = this.scope;
    return select;
  }

  render(): void {
    const filters = this.document?.getElementById('rimChannelCategoryFilters');
    if (filters) {
      const categories = [...new Set(this.channels.map(channel => String(channel.catalog_category || '').trim()).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'ru'));
      const values = ['all', ...categories];
      if (this.category !== 'all' && !categories.includes(this.category)) this.category = 'all';
      filters.innerHTML = values.map(value => {
        const label = value === 'all' ? 'Все категории' : escapeHtml(value);
        const selected = value === this.category ? ' active' : '';
        return `<button type="button" class="rim-channel-category-filter${selected}" data-rim-channel-category="${value === 'all' ? 'all' : escapeHtml(value)}" aria-pressed="${value === this.category}">${label}</button>`;
      }).join('');
    }
    const list = this.getList();
    if (list) list.innerHTML = renderChannelDirectoryRows(this.channels, this.subscribedIds, this.scope, this.query, this.category);
  }

  bindList(list: HTMLElement | null): void {
    if (this.boundList === list) return;
    this.boundList?.removeEventListener('click', this.listClickHandler);
    this.boundList?.removeEventListener('keydown', this.listKeyHandler);
    this.boundList = list;
    this.boundList?.addEventListener('click', this.listClickHandler);
    this.boundList?.addEventListener('keydown', this.listKeyHandler);
  }

  async setScope(scope: unknown): Promise<ChannelDirectoryRecord[]> {
    this.scope = normalizeChannelScope(scope);
    const select = this.document?.getElementById('rimChannelScope') as HTMLSelectElement | null;
    if (select) select.value = this.scope;
    return this.load();
  }

  async load(): Promise<ChannelDirectoryRecord[]> {
    const list = this.getList();
    if (!list) return [];
    this.ensureFilterControl();
    this.bindList(list);

    const sequence = ++this.requestSequence;
    let user: ChannelDirectoryUser | null | undefined;
    try {
      user = this.getUser?.();
    } catch (error) {
      if (sequence === this.requestSequence) list.innerHTML = `<div class="notice">${escapeHtml(errorMessage(error, 'Не удалось определить пользователя.'))}</div>`;
      return [];
    }
    if (user?.id === null || user?.id === undefined || !String(user.id).trim()) {
      list.innerHTML = '<div class="notice">Не удалось определить пользователя.</div>';
      return [];
    }

    list.innerHTML = '<div class="feature-small">Загрузка каналов…</div>';
    try {
      const result = await this.repository?.getDirectory?.(user.id);
      if (sequence !== this.requestSequence) return [];
      if (!result) throw new Error('Не удалось загрузить каталог каналов.');
      if (!result.ok) throw result.error;
      this.channels = Array.isArray(result.value.channels) ? result.value.channels.filter(isChannelRecord) : [];
      this.subscribedIds = normalizeIds(result.value.subscribedChannelIds);
      this.render();
      return this.channels;
    } catch (error) {
      if (sequence !== this.requestSequence) return [];
      try { this.logger?.warn?.('channels.directory.load.failed', { message: errorMessage(error, 'Не удалось загрузить каналы.') }); } catch { /* logging is non-fatal */ }
      list.innerHTML = `<div class="notice">${escapeHtml(errorMessage(error, 'Не удалось загрузить каналы.'))}</div>`;
      return [];
    }
  }

  invalidate(): void {
    this.requestSequence++;
  }

  dispose(): void {
    this.invalidate();
    this.boundList?.removeEventListener('click', this.listClickHandler);
    this.boundList?.removeEventListener('keydown', this.listKeyHandler);
    this.boundList = null;
    this.#unbindFilterControls();
  }
}

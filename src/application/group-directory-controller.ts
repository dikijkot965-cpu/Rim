import { escapeHtml } from '../core/html.js';

export interface DirectoryGroup extends Record<string, unknown> {
  readonly id: string;
}
export interface DirectoryPage {
  readonly groups: readonly DirectoryGroup[];
  readonly joinedGroupIds: readonly string[];
  readonly hasMore: boolean;
  readonly nextOffset: number;
}
export type DirectoryResult =
  | { readonly ok: true; readonly value: DirectoryPage }
  | { readonly ok: false; readonly error: unknown };
export interface GroupDirectoryRepositoryPort {
  getDirectory(userId: string, options: { search: string; offset: number }): PromiseLike<DirectoryResult>;
}
export interface GroupDirectoryUser { readonly id: string; }
export interface GroupDirectoryJoinResult {
  readonly ok: boolean;
  readonly error?: { readonly message?: string } | Error;
}
export interface GroupDirectoryCommandsPort {
  joinPublic?(groupId: string): GroupDirectoryJoinResult | PromiseLike<GroupDirectoryJoinResult>;
}
export interface GroupDirectoryWindow {
  showModal?(html: string): boolean | null | undefined;
  closeModal?(): void;
  openConversation?(groupId: string): unknown | PromiseLike<unknown>;
}
export interface GroupDirectoryLogger {
  warn?(event: string, fields?: Readonly<Record<string, unknown>>): void;
}
export interface GroupDirectoryControllerDependencies {
  readonly repository: GroupDirectoryRepositoryPort;
  readonly groupCommands?: GroupDirectoryCommandsPort | null;
  readonly getUser?: () => GroupDirectoryUser | null | undefined;
  readonly notify?: (message: string) => void;
  readonly documentRef?: Pick<Document, 'querySelector'>;
  readonly windowRef?: GroupDirectoryWindow | null;
  readonly logger?: GroupDirectoryLogger | null;
}
export interface RenderGroupDirectoryOptions {
  readonly joinedIds?: ReadonlySet<string> | readonly string[];
  readonly query?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeTerm(value: unknown): string {
  return String(value || '').trim().toLocaleLowerCase('ru');
}

function safeDateLabel(value: unknown): string {
  if (!value) return '';
  const date = new Date(String(value));
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function renderPublicGroupDirectory(
  groups: unknown,
  joinedIds: ReadonlySet<string> | readonly string[] = new Set(),
  query = ''
): string {
  const joined = joinedIds instanceof Set
    ? new Set(joinedIds)
    : new Set(Array.isArray(joinedIds) ? joinedIds.map(String) : []);
  const term = normalizeTerm(query);
  const rows = (Array.isArray(groups) ? groups : []).filter((group): group is Record<string, unknown> =>
    isRecord(group) && (!term || `${String(group.title || '')} ${String(group.description || '')}`.toLocaleLowerCase('ru').includes(term))
  );

  if (!rows.length) {
    return '<div class="rim-group-directory-empty">' +
      (term ? 'По запросу ничего не найдено.' : 'Публичных групп пока нет.') +
      '</div>';
  }

  return rows.map(group => {
    const groupId = String(group.id ?? '');
    const id = escapeHtml(groupId);
    const titleValue = String(group.title || 'Группа без названия');
    const title = escapeHtml(titleValue);
    const description = escapeHtml(String(group.description || 'Описание пока не добавлено.'));
    const isJoined = joined.has(groupId);
    const avatarUrl = typeof group.avatar_url === 'string' ? group.avatar_url : '';
    const avatar = avatarUrl
      ? '<img src="' + escapeHtml(avatarUrl) + '" alt="" loading="lazy">'
      : '<span>' + escapeHtml(titleValue.trim().slice(0, 1).toLocaleUpperCase('ru') || 'Г') + '</span>';
    const action = isJoined
      ? '<button type="button" class="action-btn" data-rgd-action="open" data-group-id="' + id + '">Открыть</button>'
      : '<button type="button" class="primary-btn" data-rgd-action="join" data-group-id="' + id + '">Вступить</button>';
    const created = safeDateLabel(group.created_at);
    return '<article class="rim-group-directory-card">' +
      '<div class="rim-group-directory-avatar">' + avatar + '</div>' +
      '<div class="rim-group-directory-copy"><div class="rim-group-directory-title">' + title + '</div>' +
      '<div class="rim-group-directory-description">' + description + '</div>' +
      '<div class="rim-group-directory-meta">Публичная группа' + (created ? ' · Создана ' + escapeHtml(created) : '') + '</div></div>' +
      '<div class="rim-group-directory-actions">' + action + '</div></article>';
  }).join('');
}

/** Public group discovery UI; join authorization remains in the existing RPC-backed service. */
export class GroupDirectoryController {
  readonly repository: GroupDirectoryRepositoryPort;
  readonly groupCommands: GroupDirectoryCommandsPort | null;
  readonly getUser: (() => GroupDirectoryUser | null | undefined) | undefined;
  readonly notify: (message: string) => void;
  readonly document: Pick<Document, 'querySelector'> | undefined;
  readonly window: GroupDirectoryWindow | null | undefined;
  readonly logger: GroupDirectoryLogger | null;

  groups: DirectoryGroup[] = [];
  joinedIds = new Set<string>();
  query = '';
  offset = 0;
  hasMore = false;
  loading = false;
  errorMessage = '';
  sequence = 0;
  root: HTMLElement | null = null;

  private readonly onInput: (event: Event) => void;
  private readonly onClick: (event: Event) => void;

  constructor({
    repository, groupCommands = null, getUser, notify = () => {},
    documentRef = globalThis.document, windowRef = globalThis.window as unknown as GroupDirectoryWindow, logger = null
  }: GroupDirectoryControllerDependencies = {} as GroupDirectoryControllerDependencies) {
    if (!repository) throw new TypeError('Group directory repository is required.');
    this.repository = repository;
    this.groupCommands = groupCommands;
    this.getUser = getUser;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.onInput = event => {
      const target = event.target as HTMLInputElement | null;
      if (target?.matches?.('[data-rgd-search]')) {
        this.query = target.value || '';
        void this.load();
      }
    };
    this.onClick = event => {
      void this.handleClick(event).catch(error => {
        this.warn('groups.directory.action_failed', { message: error instanceof Error ? error.message : String(error) });
        this.notify('Не удалось выполнить действие с группой. Проверьте соединение.');
      });
    };
  }

  private warn(event: string, fields: Readonly<Record<string, unknown>>): void {
    try { this.logger?.warn?.(event, fields); }
    catch { /* Logging must not interrupt directory actions. */ }
  }

  async open(): Promise<boolean> {
    this.dispose();
    const user = this.getUser?.();
    if (!user?.id) {
      this.notify('Для просмотра каталога групп войдите в РИМ.');
      return false;
    }
    const shown = this.window?.showModal?.(
      '<section class="rim-group-directory" data-rim-group-directory aria-labelledby="rimGroupDirectoryTitle">' +
        '<div class="rim-group-directory-header"><div><div class="rim-group-directory-kicker">СООБЩЕСТВА РИМ</div>' +
        '<h2 id="rimGroupDirectoryTitle">Каталог групп</h2><p>Открытые сообщества, в которые можно вступить.</p></div>' +
        '<button type="button" class="action-btn" data-rgd-action="close" aria-label="Закрыть каталог">×</button></div>' +
        '<input class="field rim-group-directory-search" type="search" data-rgd-search maxlength="120" placeholder="Поиск по названию и описанию" autocomplete="off">' +
        '<div class="rim-group-directory-list" data-rgd-list aria-live="polite"><div class="feature-small">Загрузка групп…</div></div>' +
      '</section>'
    );
    if (shown === false || shown == null) {
      this.notify('Не удалось открыть каталог групп.');
      return false;
    }
    this.root = this.document?.querySelector?.('[data-rim-group-directory]') as HTMLElement | null ?? null;
    if (!this.root) {
      this.window?.closeModal?.();
      this.notify('Не удалось подготовить каталог групп.');
      return false;
    }
    this.root.addEventListener?.('input', this.onInput);
    this.root.addEventListener?.('click', this.onClick);
    await this.load();
    return true;
  }

  async load({ append = false }: { readonly append?: boolean } = {}): Promise<DirectoryGroup[]> {
    if (append && (!this.hasMore || this.loading)) return [];
    const sequence = ++this.sequence;
    const list = this.root?.querySelector?.('[data-rgd-list]') as HTMLElement | null;
    if (!list) return [];
    if (!append) {
      this.offset = 0;
      this.hasMore = false;
      this.groups = [];
      this.joinedIds = new Set();
    }
    this.loading = true;
    this.errorMessage = '';
    if (append) this.render();
    else list.innerHTML = '<div class="feature-small">Загрузка групп…</div>';
    const requestOffset = append ? this.offset : 0;
    try {
      const user = this.getUser?.();
      if (!user?.id) throw new Error('Сессия РИМ завершена. Войдите снова.');
      const result = await this.repository.getDirectory(user.id, { search: this.query, offset: requestOffset });
      if (sequence !== this.sequence || !this.root) return [];
      if (!result.ok) throw result.error || new Error('Не удалось загрузить группы.');
      const pageGroups = Array.isArray(result.value?.groups) ? [...result.value.groups] : [];
      if (append) {
        const byId = new Map(this.groups.map(group => [String(group.id), group]));
        for (const group of pageGroups) byId.set(String(group.id), group);
        this.groups = [...byId.values()];
      } else {
        this.groups = pageGroups;
      }
      this.joinedIds = new Set([
        ...this.joinedIds,
        ...(result.value?.joinedGroupIds || []).map(String)
      ]);
      this.offset = Number.isFinite(result.value?.nextOffset)
        ? result.value.nextOffset
        : requestOffset + pageGroups.length;
      this.hasMore = result.value?.hasMore === true;
      this.render();
      return pageGroups;
    } catch (error) {
      if (sequence !== this.sequence || !this.root) return [];
      this.warn('groups.directory.load_failed', { message: error instanceof Error ? error.message : String(error) });
      this.errorMessage = error instanceof Error ? error.message : (isRecord(error) && typeof error.message === 'string' ? error.message : 'Каталог временно недоступен.');
      if (append) this.render();
      else list.innerHTML = '<div class="rim-group-directory-empty">' + escapeHtml(this.errorMessage) + '</div>';
      return [];
    } finally {
      if (sequence === this.sequence) {
        this.loading = false;
        this.render();
      }
    }
  }

  render(): void {
    const list = this.root?.querySelector?.('[data-rgd-list]') as HTMLElement | null;
    if (list) {
      const cards = this.errorMessage && !this.groups.length
        ? ''
        : renderPublicGroupDirectory(this.groups, this.joinedIds, this.query);
      list.innerHTML = cards +
        (this.errorMessage ? '<div class="rim-group-directory-empty">' + escapeHtml(this.errorMessage) + '</div>' : '') +
        (this.hasMore ? '<button type="button" class="action-btn rim-group-directory-more" data-rgd-action="more"' + (this.loading ? ' disabled aria-busy="true"' : '') + '>Показать ещё</button>' : '');
    }
  }

  async handleClick(event: Event): Promise<boolean | DirectoryGroup[]> {
    const target = event.target as Element | null;
    const button = target?.closest?.('[data-rgd-action]') as HTMLButtonElement | null;
    if (!button || !this.root?.contains?.(button)) return false;
    const action = button.dataset.rgdAction;
    if (action === 'close') {
      this.window?.closeModal?.();
      this.dispose();
      return true;
    }
    if (action === 'refresh') return this.load();
    if (action === 'more') return this.load({ append: true });
    const id = button.dataset.groupId;
    if (!id) return false;
    if (action === 'open') {
      this.window?.closeModal?.();
      this.dispose();
      await this.window?.openConversation?.(id);
      return true;
    }
    if (action === 'join') {
      if (button.disabled) return false;
      button.disabled = true;
      button.setAttribute?.('aria-busy', 'true');
      let result: GroupDirectoryJoinResult | undefined;
      try {
        result = await this.groupCommands?.joinPublic?.(id);
      } catch (error) {
        button.disabled = false;
        button.removeAttribute?.('aria-busy');
        throw error;
      }
      if (!result?.ok) {
        button.disabled = false;
        button.removeAttribute?.('aria-busy');
        this.notify(result?.error?.message || 'Не удалось вступить в группу.');
        return false;
      }
      this.joinedIds.add(String(id));
      this.notify('Вы вступили в группу.');
      this.window?.closeModal?.();
      this.dispose();
      return true;
    }
    return false;
  }

  invalidate(): void { this.sequence += 1; }

  dispose(): void {
    this.invalidate();
    this.root?.removeEventListener?.('input', this.onInput);
    this.root?.removeEventListener?.('click', this.onClick);
    this.root = null;
    this.groups = [];
    this.joinedIds = new Set();
    this.query = '';
    this.offset = 0;
    this.hasMore = false;
    this.loading = false;
    this.errorMessage = '';
  }
}

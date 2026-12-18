import { escapeHtml } from '../core/html.js';

function normalizeTerm(value) {
  return String(value || '').trim().toLocaleLowerCase('ru');
}

export function renderPublicGroupDirectory(groups, joinedIds = new Set(), query = '') {
  const joined = joinedIds instanceof Set ? joinedIds : new Set((joinedIds || []).map(String));
  const term = normalizeTerm(query);
  const rows = (Array.isArray(groups) ? groups : []).filter(group =>
    !term || `${group.title || ''} ${group.description || ''}`.toLocaleLowerCase('ru').includes(term)
  );

  if (!rows.length) {
    return '<div class="rim-group-directory-empty">' +
      (term ? 'По запросу ничего не найдено.' : 'Публичных групп пока нет.') +
      '</div>';
  }

  return rows.map(group => {
    const id = escapeHtml(group.id);
    const title = escapeHtml(group.title || 'Группа без названия');
    const description = escapeHtml(group.description || 'Описание пока не добавлено.');
    const isJoined = joined.has(String(group.id));
    const avatar = group.avatar_url
      ? '<img src="' + escapeHtml(group.avatar_url) + '" alt="" loading="lazy">'
      : '<span>' + escapeHtml(String(group.title || 'Г').trim().slice(0, 1).toLocaleUpperCase('ru') || 'Г') + '</span>';
    const action = isJoined
      ? '<button type="button" class="action-btn" data-rgd-action="open" data-group-id="' + id + '">Открыть</button>'
      : '<button type="button" class="primary-btn" data-rgd-action="join" data-group-id="' + id + '">Вступить</button>';
    const created = group.created_at
      ? new Date(group.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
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
  constructor({ repository, groupCommands, getUser, notify = () => {}, documentRef = globalThis.document, windowRef = globalThis.window, logger = null } = {}) {
    this.repository = repository;
    this.groupCommands = groupCommands;
    this.getUser = getUser;
    this.notify = notify;
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this.groups = [];
    this.joinedIds = new Set();
    this.query = '';
    this.offset = 0;
    this.hasMore = false;
    this.loading = false;
    this.errorMessage = '';
    this.sequence = 0;
    this.root = null;
    this.onInput = event => {
      if (event.target?.matches?.('[data-rgd-search]')) {
        this.query = event.target.value || '';
        return this.load();
      }
      return undefined;
    };
    this.onClick = event => {
      void this.handleClick(event).catch(error => {
        this.logger?.warn?.('groups.directory.action_failed', { message: error?.message || String(error) });
        this.notify('Не удалось выполнить действие с группой. Проверьте соединение.');
      });
    };
  }

  async open() {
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
    this.root = this.document?.querySelector?.('[data-rim-group-directory]') || null;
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

  async load({ append = false } = {}) {
    if (append && (!this.hasMore || this.loading)) return [];
    const sequence = ++this.sequence;
    const list = this.root?.querySelector?.('[data-rgd-list]');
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
      if (!result?.ok) throw result?.error || new Error('Не удалось загрузить группы.');
      const pageGroups = Array.isArray(result.value?.groups) ? result.value.groups : [];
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
      this.logger?.warn?.('groups.directory.load_failed', { message: error?.message || String(error) });
      this.errorMessage = error?.message || 'Каталог временно недоступен.';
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

  render() {
    const list = this.root?.querySelector?.('[data-rgd-list]');
    if (list) {
      const cards = this.errorMessage && !this.groups.length
        ? ''
        : renderPublicGroupDirectory(this.groups, this.joinedIds, this.query);
      list.innerHTML = cards +
        (this.errorMessage ? '<div class="rim-group-directory-empty">' + escapeHtml(this.errorMessage) + '</div>' : '') +
        (this.hasMore ? '<button type="button" class="action-btn rim-group-directory-more" data-rgd-action="more"' + (this.loading ? ' disabled aria-busy="true"' : '') + '>Показать ещё</button>' : '');
    }
  }

  async handleClick(event) {
    const button = event.target?.closest?.('[data-rgd-action]');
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
      let result;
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

  invalidate() { this.sequence += 1; }

  dispose() {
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

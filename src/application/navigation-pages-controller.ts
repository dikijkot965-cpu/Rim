import { escapeHtml, escapeAttr } from '../core/html.ts';

export interface NavigationPageTile {
  readonly action: string;
  readonly title: string;
  readonly sub: string;
  readonly disabled?: boolean;
}
export interface NavigationPagesWindow {
  readonly document?: Document;
  setNavActive?(id: string): void;
  isImperator?(): boolean;
  [key: string]: unknown;
}
export interface NavigationPagesControllerOptions {
  readonly openPage?: ((title: string, html: string) => void) | null;
  readonly setNavActive?: ((id: string) => void) | null;
  readonly windowRef?: NavigationPagesWindow;
  readonly documentRef?: Document;
}
/**
 * Secondary navigation: More / Tools as sidebar sections (same shell as Chats/Channels).
 */
export class NavigationPagesController {
  private readonly window: NavigationPagesWindow | undefined;
  private readonly document: Document | undefined;
  private readonly openPage: NavigationPagesControllerOptions['openPage'];
  private readonly setNavActive: (id: string) => void;

  constructor({
    openPage = null,
    setNavActive = null,
    windowRef = globalThis.window as unknown as NavigationPagesWindow,
    documentRef = globalThis.document
  }: NavigationPagesControllerOptions = {}) {
    this.window = windowRef;
    this.document = documentRef || windowRef?.document || globalThis.document;
    this.openPage = openPage;
    this.setNavActive = setNavActive || ((id) => this.window?.setNavActive?.(id));
  }

  #setCurrentTab(activeId: string): void {
    for (const id of ['tabChats', 'tabChannels', 'tabMusic', 'tabMoreFull', 'tabToolsFull']) {
      const tab = this.document?.getElementById?.(id);
      if (id === activeId) tab?.setAttribute?.('aria-current', 'page');
      else tab?.removeAttribute?.('aria-current');
    }
  }

  #ensureSection(id: string, title: string): HTMLElement | null {
    const doc = this.document;
    if (!doc?.getElementById) return null;
    let section = doc.getElementById(id);
    if (section) return section;
    const sidebar = doc.getElementById('sidebar') || doc.querySelector?.('.sidebar');
    if (!sidebar) return null;
    section = doc.createElement('div');
    section.id = id;
    section.className = 'page-content hidden';
    section.innerHTML = `<div class="rim-section-head"><h2 class="rim-section-title">${escapeHtml(title)}</h2></div><div class="rim-section-body"></div>`;
    sidebar.appendChild(section);
    return section;
  }

  #showOnly(sectionId: string): void {
    const doc = this.document;
    if (!doc || typeof doc.getElementById !== 'function') return;
    ['chatsSection', 'feedSection', 'channelsSection', 'musicSection', 'moreSection', 'toolsSection'].forEach(id => {
      const el = doc.getElementById(id);
      if (!el) return;
      const on = id === sectionId;
      el.classList.toggle('hidden', !on);
      if (id === 'chatsSection') {
        el.style.display = on ? 'flex' : 'none';
      } else if (id === 'moreSection' || id === 'toolsSection') {
        el.style.display = on ? 'flex' : 'none';
      } else {
        el.style.display = on ? '' : 'none';
      }
    });
    // Close open chat overlay when switching primary sections
    try {
      doc.getElementById('chatWindow')?.classList.remove('open', 'mobile-active');
      doc.getElementById('app')?.classList.remove('rim-chat-focus');
    } catch { /* ignore */ }
  }

  #gridHtml(items: readonly NavigationPageTile[]): string {
    return `<div class="rim-page-grid">${items.map(it => it.disabled
      ? `<div class="rim-page-tile rim-page-tile-disabled" aria-disabled="true"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></div>`
      : `<button class="rim-page-tile" type="button" data-rim-nav="${escapeAttr(it.action)}"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></button>`
    ).join('')}</div>`;
  }

  #paintGrid(container: Element | null, items: readonly NavigationPageTile[]): void {
    if (!container) return;
    container.innerHTML = `<div class="rim-page-grid">${items.map(it => it.disabled
      ? `<div class="rim-page-tile rim-page-tile-disabled" aria-disabled="true"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></div>`
      : `<button class="rim-page-tile" type="button" data-rim-nav="${escapeAttr(it.action)}"><b>${escapeHtml(it.title)}</b><small>${escapeHtml(it.sub)}</small></button>`
    ).join('')}</div>`;
    container.querySelectorAll<HTMLButtonElement>('button[data-rim-nav]').forEach(node => {
      node.addEventListener('click', () => {
        const action = node.getAttribute('data-rim-nav');
        if (!action) return;
        const candidate = this.window?.[action];
        const fn = typeof candidate === 'function' ? candidate as (...args: unknown[]) => unknown : null;
        if (typeof fn === 'function') {
          try { fn.call(this.window); } catch (e) { console.warn('[RIM nav]', action, e); }
        } else {
          console.warn('[RIM nav] missing', action);
        }
      });
    });
  }

  openMore(): void {
    this.setNavActive?.('more');
    this.#setCurrentTab('tabMoreFull');
    try {
      const doc = this.document;
      ['tabChats','tabChannels','tabMusic','tabToolsFull'].forEach(id => doc?.getElementById?.(id)?.classList.remove('selected'));
      doc?.getElementById?.('tabMoreFull')?.classList.add('selected');
    } catch {}
    const section = this.#ensureSection('moreSection', 'Ещё');
    this.#showOnly('moreSection');
    if (!section) {
      // Fallback when DOM shell is not available (unit tests / early boot)
      const html = this.#gridHtml([
        { action: 'rimOpenCommunityCreate', title: '＋ Создать группу или канал', sub: 'Публичный, частный или секретный E2E' },
        { action: 'rimOpenZladenChat', title: '✦ Злыдя', sub: 'Личный чат с @Zladen_bot' },
        { action: 'rimOpenZladenGroupPicker', title: '♧ Добавить Злыдю в группу', sub: 'Подключить помощника к групповой беседе' },
        { action: 'openProfile', title: '👤 Профиль', sub: 'Личные данные и аватар' },
        { action: 'openSettings', title: '⚙ Настройки', sub: 'Язык, тема и приватность' },
        { action: 'openImperialCabinet', title: '⚜ Имперский кабинет', sub: 'Уведомления и служебные разделы' },
        { action: 'rimCalls', title: '☎ Звонки', sub: 'Голосовые и видеозвонки' },
        { action: 'rimSearch', title: '⌕ Поиск', sub: 'Пользователи, каналы и сообщества' },
        { action: 'rimAdmin', title: '⚜ Императорская панель', sub: 'Реклама и статистика' }
      ]);
      this.openPage?.('Ещё', html);
      return;
    }
    const body = section.querySelector('.rim-section-body') || section;
    this.#paintGrid(body, [
        { action: 'rimOpenCommunityCreate', title: '＋ Создать группу или канал', sub: 'Публичный, частный или секретный E2E' },
      { action: 'rimOpenZladenChat', title: '✦ Злыдя', sub: 'Личный чат с @Zladen_bot' },
      { action: 'rimOpenZladenGroupPicker', title: '♧ Добавить Злыдю в группу', sub: 'Подключить помощника к групповой беседе' },
      { action: 'openProfile', title: '👤 Профиль', sub: 'Личные данные и аватар' },
      { action: 'openSettings', title: '⚙ Настройки', sub: 'Язык, тема и приватность' },
      { action: 'openImperialCabinet', title: '⚜ Имперский кабинет', sub: 'Уведомления и служебные разделы' },
      { action: 'rimCalls', title: '☎ Звонки', sub: 'Голосовые и видеозвонки' },
      { action: 'rimSearch', title: '⌕ Поиск', sub: 'Пользователи, каналы и сообщества' },
      { action: 'rimAdmin', title: '⚜ Императорская панель', sub: 'Реклама и статистика' }
    ]);
  }

  openTools(): void {
    this.setNavActive?.('tools');
    this.#setCurrentTab('tabToolsFull');
    try {
      const doc = this.document;
      ['tabChats','tabChannels','tabMusic','tabMoreFull'].forEach(id => doc?.getElementById?.(id)?.classList.remove('selected'));
      doc?.getElementById?.('tabToolsFull')?.classList.add('selected');
    } catch {}
    const section = this.#ensureSection('toolsSection', 'Инструменты');
    this.#showOnly('toolsSection');
    const items: NavigationPageTile[] = [
      { action: 'rimOpenFinance', title: 'Финансы', sub: 'Счета, переводы, пополнение, вывод и история операций' },
      { action: 'rimOpenCurrencies', title: 'Валюты', sub: 'Каталог, частные валюты и эмиссия' },
      { action: 'rimOpenExchanges', title: 'Биржи', sub: 'Валюты, ассигнации, именные инструменты и торговля' },
      { action: 'rimOpenMarket', title: 'RIM Маркет', sub: 'Каталог товаров, заказы, продавцы и отзывы' },
      { action: 'rimOpenBanks', title: 'Банки', sub: 'Банковские учреждения, вклады, кредиты и обслуживание' },
      { action: 'rimOpenRcb', title: 'РЦБ', sub: 'Ключевая ставка, резервные нормативы и решения' },
      { action: 'rimOpenRinChat', title: 'РИН', sub: 'Русская Императорская Нейросеть' },
      { action: 'newDirectChat', title: 'Новый чат', sub: 'Найти пользователя и начать переписку' },
      { action: 'rimSearch', title: 'Поиск', sub: 'Поиск по сообщениям и материалам RIM' },
      { action: 'openPinnedMessages', title: 'Закреплённое', sub: 'Сохранённые сообщения текущего чата' },
      { action: 'openNotificationSettings', title: 'Уведомления', sub: 'Настройка оповещений' },
      { action: 'rimOpenBots', title: 'Боты и Царь-бот', sub: 'Создание и настройка ботов' },
      { action: 'openMorePage', title: 'Дополнительные инструменты', sub: 'Остальные функции RIM' }
    ];
    if (this.window?.isImperator?.() === true) items.push({ action: 'rimOpenZladenSettings', title: '⚙ Настроить Злыдю', sub: 'Имя, аватар и ссылка системного помощника' });
    if (!section) {
      this.openPage?.('Инструменты', this.#gridHtml(items));
      return;
    }
    const body = section.querySelector('.rim-section-body') || section;
    this.#paintGrid(body, items);
  }
}

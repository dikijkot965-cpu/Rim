import { escapeHtml } from '../core/html.js';

export interface ShellPageDocument {
  readonly body: HTMLElement;
  getElementById(id: string): HTMLElement | null;
  querySelector<E extends Element = Element>(selectors: string): E | null;
  createElement<K extends keyof HTMLElementTagNameMap>(tagName: K): HTMLElementTagNameMap[K];
}
export interface ShellPageWindow {
  [name: string]: unknown;
}
const NAV_IDS = ['tabChats', 'tabChannels', 'tabMusic', 'tabMoreFull', 'tabToolsFull'] as const;
const NAV_MAP: Readonly<Record<string, string>> = Object.freeze({
  chats: 'tabChats',
  channels: 'tabChannels',
  music: 'tabMusic',
  more: 'tabMoreFull',
  tools: 'tabToolsFull'
});

/**
 * Full-page overlays for More / Tools / secondary shells.
 * Uses the existing .rim-fullpage CSS contract.
 */
export class ShellPageController {
  private readonly document: ShellPageDocument;
  private readonly window: ShellPageWindow;
  private previousGlobals: Record<string, unknown> | null = null;
  private boundGlobals: Record<string, unknown> | null = null;

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as ShellPageWindow
  }: { documentRef?: ShellPageDocument; windowRef?: ShellPageWindow } = {}) {
    this.document = documentRef;
    this.window = windowRef;
  }

  setNavActive(which: string): void {
    const doc = this.document;
    NAV_IDS.forEach(id => {
      doc.getElementById(id)?.classList.toggle('selected', id === NAV_MAP[which]);
    });
    (['chats', 'channels', 'music'] as const).forEach(name => {
      const id = 'tab' + name[0].toUpperCase() + name.slice(1);
      doc.getElementById(id)?.classList.toggle('selected', name === which);
    });
  }

  closePage(): void {
    this.document.getElementById('rimFullPage')?.remove();
    this.document.getElementById('app')?.classList.remove('rim-search-open');
  }

  fullPage(title: string, body: string): HTMLElement {
    this.closePage();
    const main = this.document.querySelector<HTMLElement>('.main') || this.document.body;
    const root = this.document.createElement('section');
    root.className = 'rim-fullpage';
    root.id = 'rimFullPage';
    root.innerHTML = `<header class="rim-page-head"><button type="button" class="icon-btn" data-rim-close-page>‹</button><div class="rim-page-title">${escapeHtml(title)}</div><button type="button" class="icon-btn rim-floating-close" data-rim-close-page>×</button></header><div class="rim-page-body">${body}</div>`;
    main.appendChild(root);
    root.querySelectorAll('[data-rim-close-page]').forEach(button => {
      button.addEventListener('click', () => this.closePage());
    });
    return root;
  }

  bindGlobals(): void {
    if (this.boundGlobals) return;
    const win = this.window;
    this.previousGlobals = {
      fullPage: win.fullPage,
      rimClosePage: win.rimClosePage,
      closePage: win.closePage,
      setNavActive: win.setNavActive,
      __RIM_SHELL_PAGE_OWNED: win.__RIM_SHELL_PAGE_OWNED
    };
    const bound = {
      fullPage: (title: string, body: string) => this.fullPage(title, body),
      rimClosePage: () => this.closePage(),
      closePage: () => this.closePage(),
      setNavActive: (which: string) => this.setNavActive(which),
      __RIM_SHELL_PAGE_OWNED: true
    };
    this.boundGlobals = bound;
    Object.assign(win, bound);
  }

  dispose(): void {
    const win = this.window;
    if (!this.boundGlobals || !this.previousGlobals) return;
    const globalNames = ['fullPage', 'rimClosePage', 'closePage', 'setNavActive'];
    const stillOwnsAllGlobals = globalNames.every(name => win[name] === this.boundGlobals?.[name]);
    for (const name of Object.keys(this.boundGlobals)) {
      if (name === '__RIM_SHELL_PAGE_OWNED' && !stillOwnsAllGlobals) continue;
      if (win[name] !== this.boundGlobals[name]) continue;
      const previous = this.previousGlobals[name];
      if (previous === undefined) delete win[name];
      else win[name] = previous;
    }
    this.boundGlobals = null;
    this.previousGlobals = null;
  }
}

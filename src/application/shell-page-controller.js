import { escapeHtml } from '../core/html.js';
/**
 * Full-page overlays for More / Tools / secondary shells.
 * Uses the existing .rim-fullpage CSS contract.
 */
export class ShellPageController {
  constructor({ documentRef = globalThis.document, windowRef = globalThis.window } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.previousGlobals = null;
    this.boundGlobals = null;
  }

  setNavActive(which) {
    const doc = this.document;
    const map = {
      chats: 'tabChats',
      channels: 'tabChannels',
      music: 'tabMusic',
      more: 'tabMoreFull',
      tools: 'tabToolsFull'
    };
    ['tabChats', 'tabChannels', 'tabMusic', 'tabMoreFull', 'tabToolsFull'].forEach(id => {
      doc.getElementById(id)?.classList.toggle('selected', id === map[which]);
    });
    ['chats', 'channels', 'music'].forEach(name => {
      const el = doc.getElementById('tab' + name[0].toUpperCase() + name.slice(1));
      el?.classList.toggle('selected', name === which);
    });
  }

  closePage() {
    this.document.getElementById('rimFullPage')?.remove();
    this.document.getElementById('app')?.classList.remove('rim-search-open');
  }

  fullPage(title, body) {
    this.closePage();
    const main = this.document.querySelector('.main') || this.document.body;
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

  bindGlobals() {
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
      fullPage: (title, body) => this.fullPage(title, body),
      rimClosePage: () => this.closePage(),
      closePage: () => this.closePage(),
      setNavActive: which => this.setNavActive(which),
      __RIM_SHELL_PAGE_OWNED: true
    };
    this.boundGlobals = bound;
    Object.assign(win, bound);
  }

  dispose() {
    const win = this.window;
    if (!this.boundGlobals || !this.previousGlobals) return;
    const globalNames = ['fullPage', 'rimClosePage', 'closePage', 'setNavActive'];
    const stillOwnsAllGlobals = globalNames.every(name => win[name] === this.boundGlobals[name]);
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

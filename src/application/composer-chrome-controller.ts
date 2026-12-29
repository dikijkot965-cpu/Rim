/** Typed boundary for the legacy-compatible composer chrome controller. */
interface ComposerEvent {
  key?: string;
  keyCode?: number;
  isComposing?: boolean;
  shiftKey?: boolean;
  preventDefault?: () => void;
  target?: ComposerNode | null;
}
interface ComposerNode {
  id?: string;
  className?: string;
  type?: string;
  placeholder?: string;
  innerHTML?: string;
  isConnected?: boolean;
  scrollHeight?: number;
  style?: { height?: string; overflowY?: string };
  dataset?: Record<string, string | undefined>;
  classList?: { toggle(name: string): unknown };
  focus?: (options?: { preventScroll?: boolean }) => void;
  click?: () => void;
  remove?: () => void;
  setAttribute?: (name: string, value: string) => void;
  addEventListener?: (type: string, listener: (event: ComposerEvent) => void) => void;
  appendChild?: (node: ComposerNode) => void;
  closest?: (selector: string) => ComposerNode | null;
  getAttribute?: (name: string) => string | null;
}
interface ComposerDocument {
  activeElement?: ComposerNode | null;
  body?: ComposerNode;
  getElementById?: (id: string) => ComposerNode | null;
  querySelector?: (selector: string) => ComposerNode | null;
  createElement?: (tagName: string) => ComposerNode;
}
interface ComposerWindow {
  sendMessage?: () => unknown;
  rimStartVoiceMessage?: () => unknown;
  messageKeydown?: (event: ComposerEvent) => void;
  resizeComposer?: (element?: ComposerNode) => void;
  toggleStickers?: () => void;
  rimOpenAttachSheet?: () => void;
  requestAnimationFrame?: (callback: () => void) => number;
  cancelAnimationFrame?: (handle: number) => void;
}
interface ComposerLogger {
  warn?: (event: string, details: { message: string }) => void;
}
export interface ComposerChromeControllerOptions {
  documentRef?: ComposerDocument;
  windowRef?: ComposerWindow;
  sendMessage?: (() => unknown) | null;
  notify?: (message: string) => void;
  logger?: ComposerLogger | null;
}

/**
 * Composer chrome: Enter-to-send, autosize, stickers panel, attach sheet.
 * Does not own message mutation — only input chrome.
 */
export class ComposerChromeController {
  declare private document: ComposerDocument | undefined;
  declare private window: ComposerWindow | undefined;
  declare private sendMessage: (() => unknown) | null;
  declare private notify: (message: string) => void;
  declare private logger: ComposerLogger | null;
  declare private _bound: boolean;
  declare private _resizeFrame: number | null;
  declare private _resizePending: ComposerNode | null;
  declare private _restoreFocusAfterPointerSend: boolean;

  constructor({
    documentRef = globalThis.document as unknown as ComposerDocument,
    windowRef = globalThis.window as unknown as ComposerWindow,
    sendMessage = null,
    notify = () => {},
    logger = null
  }: ComposerChromeControllerOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.sendMessage = sendMessage;
    this.notify = notify;
    this.logger = logger;
    this._bound = false;
    this._resizeFrame = null;
    this._resizePending = null;
    this._restoreFocusAfterPointerSend = false;
  }

  messageKeydown(event?: ComposerEvent | null): void {
    if (!event || event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault?.();
      const send = this.sendMessage || this.window?.sendMessage;
      if (typeof send !== 'function') {
        this.notify?.('Отправка сообщения пока недоступна.');
        return;
      }
      const input = this.document?.getElementById?.('messageInput') || null;
      const restoreFocus = this.document?.activeElement === input;
      void Promise.resolve().then(() => send()).then(() => {
        if (restoreFocus) this.restoreComposerFocus(input);
      }).catch(error => {
        this.logger?.warn?.('composer.send.keydown', {
          message: error?.message || String(error)
        });
        this.notify?.('Не удалось отправить сообщение: ' + (error?.message || String(error)));
      });
    }
  }

  restoreComposerFocus(input: ComposerNode | null = this.document?.getElementById?.('messageInput') || null): void {
    if (!input || input.isConnected === false) return;
    try {
      input.focus?.({ preventScroll: true });
    } catch {
      try { input.focus?.(); } catch { /* detached or unsupported input */ }
    }
    this.resizeComposer(input);
  }

  resizeComposer(el?: ComposerNode | null): void {
    const node = el || this.document?.getElementById?.('messageInput') || null;
    if (!node) return;
    this._resizePending = node;
    if (this._resizeFrame != null) return;

    const raf = this.window?.requestAnimationFrame;
    if (typeof raf !== 'function') {
      this._applyComposerHeight(node);
      this._resizePending = null;
      return;
    }
    this._resizeFrame = raf.call(this.window, () => {
      this._resizeFrame = null;
      const target = this._resizePending;
      this._resizePending = null;
      if (target) this._applyComposerHeight(target);
    });
  }

  _applyComposerHeight(node: ComposerNode): void {
    try {
      const minHeight = 40;
      const maxHeight = 120;
      if (!node.style) return;
      node.style.height = 'auto';
      const measured = Number(node.scrollHeight) || minHeight;
      const next = Math.min(maxHeight, Math.max(minHeight, measured));
      const current = Number.parseFloat(node.style.height);
      if (!Number.isFinite(current) || Math.abs(current - next) > 1) node.style.height = String(next) + 'px';
      node.style.overflowY = measured > maxHeight ? 'auto' : 'hidden';
    } catch { /* ignore */ }
  }

  toggleStickers(): void {
    const panel = this.document?.getElementById?.('stickerPanel');
    if (!panel) return;
    panel.classList?.toggle('hidden');
  }

  openAttachSheet(): void {
    const doc = this.document;
    if (!doc?.createElement || !doc.body) return;
    doc.getElementById?.('rimAttachSheet')?.remove?.();
    const sheet = doc.createElement('div');
    sheet.id = 'rimAttachSheet';
    sheet.className = 'rim-attach-sheet';
    sheet.setAttribute?.('role', 'dialog');
    sheet.setAttribute?.('aria-modal', 'true');
    sheet.setAttribute?.('aria-label', 'Вложения');
    sheet.innerHTML = `<div class="rim-msg-sheet-backdrop" data-rim-attach="close"></div>
    <div class="rim-attach-panel">
      <button type="button" class="rim-attach-item" data-rim-attach="photo">📷 Камера / Фото</button>
      <button type="button" class="rim-attach-item" data-rim-attach="gallery">🖼 Галерея</button>
      <button type="button" class="rim-attach-item" data-rim-attach="file">📄 Файлы</button>
      <button type="button" class="rim-attach-item" data-rim-attach="stickers">😀 Стикеры</button>
      <button type="button" class="rim-attach-item" data-rim-attach="connectors">🔌 Коннекторы</button>
      <button type="button" class="rim-attach-item" data-rim-attach="close">Закрыть</button>
    </div>`;
    sheet.addEventListener?.('click', (event) => {
      const btn = event.target?.closest?.('[data-rim-attach]');
      if (!btn) return;
      const action = btn.getAttribute?.('data-rim-attach');
      sheet.remove?.();
      if (action === 'photo' || action === 'gallery') {
        doc.getElementById?.('imageInput')?.click?.();
      } else if (action === 'file') {
        doc.getElementById?.('fileInput')?.click?.();
      } else if (action === 'stickers') {
        this.toggleStickers();
      } else if (action === 'connectors') {
        this.notify?.('Коннекторы — скоро будет реализовано.');
      }
    });
    doc.body.appendChild?.(sheet);
  }

  bindGlobals(): void {
    const win = this.window;
    if (!win) return;
    win.messageKeydown = (event) => this.messageKeydown(event);
    win.resizeComposer = (el) => this.resizeComposer(el);
    win.toggleStickers = () => this.toggleStickers();
    win.rimOpenAttachSheet = () => this.openAttachSheet();
  }

  installDomHooks(): void {
    const doc = this.document;
    if (!doc) return;
    this._bound = true;
    const attachButton = doc.getElementById?.('rimAttachBtn');
    if (attachButton && !attachButton.dataset?.rimAttachClickBound) {
      if (attachButton.dataset) attachButton.dataset.rimAttachClickBound = '1';
      attachButton.addEventListener?.('click', () => this.openAttachSheet());
    }
    const voiceButton = doc.getElementById?.('rimVoiceBtn');
    if (voiceButton && !voiceButton.dataset?.rimVoiceClickBound) {
      if (voiceButton.dataset) voiceButton.dataset.rimVoiceClickBound = '1';
      voiceButton.addEventListener?.('click', () => {
        if (typeof this.window?.rimStartVoiceMessage === 'function') this.window.rimStartVoiceMessage();
        else this.notify?.('Запись голосовых скоро будет доступна.');
      });
    }
    const input = doc.getElementById?.('messageInput');
    const sendButton = doc.querySelector?.('.send-btn');
    if (input && sendButton && !sendButton.dataset?.rimFocusRestoreBound) {
      if (sendButton.dataset) sendButton.dataset.rimFocusRestoreBound = '1';
      sendButton.addEventListener?.('pointerdown', () => {
        this._restoreFocusAfterPointerSend = doc.activeElement === input;
      });
      sendButton.addEventListener?.('click', () => {
        if (!this._restoreFocusAfterPointerSend) return;
        this._restoreFocusAfterPointerSend = false;
        const restore = () => this.restoreComposerFocus(input);
        const raf = this.window?.requestAnimationFrame;
        if (typeof raf === 'function') raf.call(this.window, restore);
        else Promise.resolve().then(restore);
      });
    }
    if (input && !input.dataset?.rimComposerBound) {
      if (input.dataset) input.dataset.rimComposerBound = '1';
      input.addEventListener?.('input', () => this.resizeComposer(input));
      input.addEventListener?.('compositionend', () => this.resizeComposer(input));
      this.resizeComposer(input);
    }
  }

  dispose(): void {
    try {
      if (this._resizeFrame != null) this.window?.cancelAnimationFrame?.(this._resizeFrame);
      this._resizeFrame = null;
      this._resizePending = null;
    } catch { /* ignore */ }
  }
}

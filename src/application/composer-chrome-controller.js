/**
 * Composer chrome: Enter-to-send, autosize, stickers panel, attach sheet.
 * Does not own message mutation — only input chrome.
 */
class ComposerChromeController {
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    sendMessage = null,
    notify = () => {},
    logger = null
  } = {}) {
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
  messageKeydown(event) {
    if (!event || event.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault?.();
      const send = this.sendMessage || this.window?.sendMessage;
      if (typeof send !== "function") {
        this.notify?.("Отправка сообщения пока недоступна.");
        return;
      }
      const input = this.document?.getElementById?.("messageInput") || null;
      const restoreFocus = this.document?.activeElement === input;
      void Promise.resolve().then(() => send()).then(() => {
        if (restoreFocus) this.restoreComposerFocus(input);
      }).catch((error) => {
        this.logger?.warn?.("composer.send.keydown", {
          message: error?.message || String(error)
        });
        this.notify?.("Не удалось отправить сообщение: " + (error?.message || String(error)));
      });
    }
  }
  restoreComposerFocus(input = this.document?.getElementById?.("messageInput") || null) {
    if (!input || input.isConnected === false) return;
    try {
      input.focus?.({ preventScroll: true });
    } catch {
      try {
        input.focus?.();
      } catch {
      }
    }
    this.resizeComposer(input);
  }
  resizeComposer(el) {
    const node = el || this.document?.getElementById?.("messageInput") || null;
    if (!node) return;
    this._resizePending = node;
    if (this._resizeFrame != null) return;
    const raf = this.window?.requestAnimationFrame;
    if (typeof raf !== "function") {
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
  _applyComposerHeight(node) {
    try {
      const minHeight = 40;
      const maxHeight = 120;
      if (!node.style) return;
      node.style.height = "auto";
      const measured = Number(node.scrollHeight) || minHeight;
      const next = Math.min(maxHeight, Math.max(minHeight, measured));
      const current = Number.parseFloat(node.style.height);
      if (!Number.isFinite(current) || Math.abs(current - next) > 1) node.style.height = String(next) + "px";
      node.style.overflowY = measured > maxHeight ? "auto" : "hidden";
    } catch {
    }
  }
  toggleStickers() {
    const panel = this.document?.getElementById?.("stickerPanel");
    if (!panel) return;
    panel.classList?.toggle("hidden");
  }
  openAttachSheet() {
    const doc = this.document;
    if (!doc?.createElement || !doc.body) return;
    doc.getElementById?.("rimAttachSheet")?.remove?.();
    const sheet = doc.createElement("div");
    sheet.id = "rimAttachSheet";
    sheet.className = "rim-attach-sheet";
    sheet.setAttribute?.("role", "dialog");
    sheet.setAttribute?.("aria-modal", "true");
    sheet.setAttribute?.("aria-label", "Вложения");
    sheet.innerHTML = `<div class="rim-msg-sheet-backdrop" data-rim-attach="close"></div>
    <div class="rim-attach-panel">
      <button type="button" class="rim-attach-item" data-rim-attach="photo">📷 Камера / Фото</button>
      <button type="button" class="rim-attach-item" data-rim-attach="gallery">🖼 Галерея</button>
      <button type="button" class="rim-attach-item" data-rim-attach="file">📄 Файлы</button>
      <button type="button" class="rim-attach-item" data-rim-attach="stickers">😀 Стикеры</button>
      <button type="button" class="rim-attach-item" data-rim-attach="connectors">🔌 Коннекторы</button>
      <button type="button" class="rim-attach-item" data-rim-attach="close">Закрыть</button>
    </div>`;
    sheet.addEventListener?.("click", (event) => {
      const btn = event.target?.closest?.("[data-rim-attach]");
      if (!btn) return;
      const action = btn.getAttribute?.("data-rim-attach");
      sheet.remove?.();
      if (action === "photo" || action === "gallery") {
        doc.getElementById?.("imageInput")?.click?.();
      } else if (action === "file") {
        doc.getElementById?.("fileInput")?.click?.();
      } else if (action === "stickers") {
        this.toggleStickers();
      } else if (action === "connectors") {
        this.notify?.("Коннекторы — скоро будет реализовано.");
      }
    });
    doc.body.appendChild?.(sheet);
  }
  bindGlobals() {
    const win = this.window;
    if (!win) return;
    win.messageKeydown = (event) => this.messageKeydown(event);
    win.resizeComposer = (el) => this.resizeComposer(el);
    win.toggleStickers = () => this.toggleStickers();
    win.rimOpenAttachSheet = () => this.openAttachSheet();
  }
  installDomHooks() {
    if (this._bound) return;
    const doc = this.document;
    if (!doc) return;
    this._bound = true;
    doc.getElementById?.("rimAttachBtn")?.addEventListener?.("click", () => this.openAttachSheet());
    const voiceButton = doc.getElementById?.("rimVoiceBtn");
    if (voiceButton && !voiceButton.dataset?.rimVoiceClickBound) {
      if (voiceButton.dataset) voiceButton.dataset.rimVoiceClickBound = "1";
      voiceButton.addEventListener?.("click", () => {
        if (typeof this.window?.rimStartVoiceMessage === "function") this.window.rimStartVoiceMessage();
        else this.notify?.("Запись голосовых скоро будет доступна.");
      });
    }
    const input = doc.getElementById?.("messageInput");
    const sendButton = doc.querySelector?.(".send-btn");
    if (input && sendButton && !sendButton.dataset?.rimFocusRestoreBound) {
      if (sendButton.dataset) sendButton.dataset.rimFocusRestoreBound = "1";
      sendButton.addEventListener?.("pointerdown", () => {
        this._restoreFocusAfterPointerSend = doc.activeElement === input;
      });
      sendButton.addEventListener?.("click", () => {
        if (!this._restoreFocusAfterPointerSend) return;
        this._restoreFocusAfterPointerSend = false;
        const restore = () => this.restoreComposerFocus(input);
        const raf = this.window?.requestAnimationFrame;
        if (typeof raf === "function") raf.call(this.window, restore);
        else Promise.resolve().then(restore);
      });
    }
    if (input && !input.dataset?.rimComposerBound) {
      if (input.dataset) input.dataset.rimComposerBound = "1";
      input.addEventListener?.("input", () => this.resizeComposer(input));
      input.addEventListener?.("compositionend", () => this.resizeComposer(input));
      this.resizeComposer(input);
    }
  }
  dispose() {
    try {
      if (this._resizeFrame != null) this.window?.cancelAnimationFrame?.(this._resizeFrame);
      this._resizeFrame = null;
      this._resizePending = null;
    } catch {
    }
  }
}
export {
  ComposerChromeController
};

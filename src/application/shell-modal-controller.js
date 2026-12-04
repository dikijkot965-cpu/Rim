/**
 * Owns the global modal root contract: showModal / closeModal.
 * Keeps a single presentation surface for dialogs across the app.
 */
export class ShellModalController {
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    rootId = 'modalRoot'
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.rootId = rootId;
    this.backdropClick = null;
  }

  #root() {
    return this.document?.getElementById?.(this.rootId) || null;
  }

  /**
   * Render trusted, application-authored modal markup.
   * Never pass user-generated or remote HTML to this method; dynamic values
   * must be escaped by the caller or inserted through textContent.
   */
  show(html) {
    const root = this.#root();
    if (!root) return false;
    this.#removeBackdropListener();
    root.innerHTML = `
  <div class="modal-backdrop">
   <div class="modal">${html || ''}</div>
  </div>`;
    const backdrop = root.querySelector?.('.modal-backdrop');
    if (backdrop?.addEventListener) {
      this.backdropClick = event => {
        if (event?.target === backdrop) this.close();
      };
      backdrop.addEventListener('click', this.backdropClick);
    }
    return true;
  }

  #removeBackdropListener() {
    const root = this.#root();
    const backdrop = root?.querySelector?.('.modal-backdrop');
    if (backdrop && this.backdropClick) {
      backdrop.removeEventListener?.('click', this.backdropClick);
    }
    this.backdropClick = null;
  }

  close() {
    const root = this.#root();
    if (!root) return false;
    this.#removeBackdropListener();
    root.innerHTML = '';
    return true;
  }

  bindGlobals() {
    const win = this.window;
    win.__RIM_MODAL_OWNED = true;
    win.showModal = html => this.show(html);
    win.closeModal = () => this.close();
  }

  dispose() {
    this.#removeBackdropListener();
    try {
      this.window.__RIM_MODAL_OWNED = false;
    } catch { /* ignore */ }
  }
}

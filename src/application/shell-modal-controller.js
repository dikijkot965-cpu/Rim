class ShellModalController {
  document;
  window;
  rootId;
  backdropClick;
  previousGlobals;
  boundGlobals;
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    rootId = "modalRoot"
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.rootId = rootId;
    this.backdropClick = null;
    this.previousGlobals = null;
    this.boundGlobals = null;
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
   <div class="modal">${html || ""}</div>
  </div>`;
    const backdrop = root.querySelector?.(".modal-backdrop");
    if (backdrop?.addEventListener) {
      this.backdropClick = (event) => {
        if (event.target === backdrop) this.close();
      };
      backdrop.addEventListener("click", this.backdropClick);
    }
    return true;
  }
  #removeBackdropListener() {
    const root = this.#root();
    const backdrop = root?.querySelector?.(".modal-backdrop");
    if (backdrop && this.backdropClick) {
      backdrop.removeEventListener?.("click", this.backdropClick);
    }
    this.backdropClick = null;
  }
  close() {
    const root = this.#root();
    if (!root) return false;
    this.#removeBackdropListener();
    root.innerHTML = "";
    const returnToSettings = this.window?.__rimSettingsReturn;
    if (typeof returnToSettings === "function") {
      try {
        if (this.window) delete this.window.__rimSettingsReturn;
      } catch {
        if (this.window) this.window.__rimSettingsReturn = null;
      }
      queueMicrotask(() => {
        try {
          returnToSettings();
        } catch (error) {
          console.warn("[RIM settings] return navigation failed", error);
        }
      });
    }
    return true;
  }
  bindGlobals() {
    if (this.boundGlobals) return true;
    const win = this.window;
    if (!win) return false;
    this.previousGlobals = { showModal: win.showModal, closeModal: win.closeModal };
    const showModal = (html) => this.show(html);
    const closeModal = () => this.close();
    this.boundGlobals = { showModal, closeModal };
    win.showModal = showModal;
    win.closeModal = closeModal;
    return true;
  }
  dispose() {
    this.#removeBackdropListener();
    if (!this.boundGlobals) return;
    const win = this.window;
    if (!win) {
      this.boundGlobals = null;
      this.previousGlobals = null;
      return;
    }
    if (win.showModal === this.boundGlobals.showModal) {
      if (typeof this.previousGlobals?.showModal === "function") win.showModal = this.previousGlobals.showModal;
      else delete win.showModal;
    }
    if (win.closeModal === this.boundGlobals.closeModal) {
      if (typeof this.previousGlobals?.closeModal === "function") win.closeModal = this.previousGlobals.closeModal;
      else delete win.closeModal;
    }
    this.boundGlobals = null;
    this.previousGlobals = null;
  }
}
export {
  ShellModalController
};

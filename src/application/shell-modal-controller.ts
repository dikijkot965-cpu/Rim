/**
 * Owns the global modal root contract: showModal / closeModal.
 * Keeps a single presentation surface for dialogs across the app.
 */
export interface ShellModalWindow {
  showModal?: (html: string) => unknown;
  closeModal?: () => unknown;
  __rimSettingsReturn?: unknown;
  [key: string]: unknown;
}
export interface ShellModalControllerOptions {
  documentRef?: Pick<Document, 'getElementById'>;
  windowRef?: ShellModalWindow | null;
  rootId?: string;
}
interface ModalGlobals {
  showModal: (html: string) => boolean;
  closeModal: () => boolean;
}
interface PreviousModalGlobals {
  showModal?: (html: string) => unknown;
  closeModal?: () => unknown;
}

export class ShellModalController {
  private readonly document?: Pick<Document, 'getElementById'>;
  private readonly window: ShellModalWindow | null | undefined;
  private readonly rootId: string;
  private backdropClick: EventListener | null;
  private previousGlobals: PreviousModalGlobals | null;
  private boundGlobals: ModalGlobals | null;

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window as unknown as ShellModalWindow | undefined,
    rootId = 'modalRoot'
  }: ShellModalControllerOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.rootId = rootId;
    this.backdropClick = null;
    this.previousGlobals = null;
    this.boundGlobals = null;
  }

  #root(): HTMLElement | null {
    return this.document?.getElementById?.(this.rootId) || null;
  }

  /**
   * Render trusted, application-authored modal markup.
   * Never pass user-generated or remote HTML to this method; dynamic values
   * must be escaped by the caller or inserted through textContent.
   */
  show(html: string): boolean {
    const root = this.#root();
    if (!root) return false;
    this.#removeBackdropListener();
    root.innerHTML = `
  <div class="modal-backdrop">
   <div class="modal">${html || ''}</div>
  </div>`;
    const backdrop = root.querySelector?.('.modal-backdrop') as HTMLElement | null;
    if (backdrop?.addEventListener) {
      this.backdropClick = (event: Event) => {
        if (event.target === backdrop) this.close();
      };
      backdrop.addEventListener('click', this.backdropClick);
    }
    return true;
  }

  #removeBackdropListener(): void {
    const root = this.#root();
    const backdrop = root?.querySelector?.('.modal-backdrop') as HTMLElement | null;
    if (backdrop && this.backdropClick) {
      backdrop.removeEventListener?.('click', this.backdropClick);
    }
    this.backdropClick = null;
  }

  close(): boolean {
    const root = this.#root();
    if (!root) return false;
    this.#removeBackdropListener();
    root.innerHTML = '';
    const returnToSettings = this.window?.__rimSettingsReturn;
    if (typeof returnToSettings === 'function') {
      try {
        if (this.window) delete this.window.__rimSettingsReturn;
      } catch {
        if (this.window) this.window.__rimSettingsReturn = null;
      }
      queueMicrotask(() => {
        try {
          (returnToSettings as () => void)();
        } catch (error) {
          console.warn('[RIM settings] return navigation failed', error);
        }
      });
    }
    return true;
  }

  bindGlobals(): boolean {
    if (this.boundGlobals) return true;
    const win = this.window;
    if (!win) return false;
    this.previousGlobals = { showModal: win.showModal, closeModal: win.closeModal };
    const showModal = (html: string) => this.show(html);
    const closeModal = () => this.close();
    this.boundGlobals = { showModal, closeModal };
    win.showModal = showModal;
    win.closeModal = closeModal;
    return true;
  }

  dispose(): void {
    this.#removeBackdropListener();
    if (!this.boundGlobals) return;
    const win = this.window;
    if (!win) {
      this.boundGlobals = null;
      this.previousGlobals = null;
      return;
    }
    if (win.showModal === this.boundGlobals.showModal) {
      if (typeof this.previousGlobals?.showModal === 'function') win.showModal = this.previousGlobals.showModal;
      else delete win.showModal;
    }
    if (win.closeModal === this.boundGlobals.closeModal) {
      if (typeof this.previousGlobals?.closeModal === 'function') win.closeModal = this.previousGlobals.closeModal;
      else delete win.closeModal;
    }
    this.boundGlobals = null;
    this.previousGlobals = null;
  }
}

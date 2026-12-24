/**
 * Typed mobile viewport adapter.
 * visualViewport panning must never mutate message history scroll position.
 */
type StylePort = {
  getPropertyValue?: (name: string) => string;
  setProperty?: (name: string, value: string) => void;
  removeProperty?: (name: string) => void;
};
type EventTargetPort = {
  addEventListener?: (name: string, listener: () => void) => void;
  removeEventListener?: (name: string, listener: () => void) => void;
};
type VisualViewportPort = EventTargetPort & { height?: number; offsetTop?: number };
type ScrollContainerPort = { scrollHeight: number; scrollTop: number; clientHeight: number };
type DocumentPort = {
  documentElement?: { style?: StylePort; clientHeight?: number };
  activeElement?: unknown;
  getElementById?: (id: string) => HTMLElement | null;
};
type WindowPort = EventTargetPort & {
  visualViewport?: VisualViewportPort | null;
  innerHeight?: number;
  requestAnimationFrame?: (callback: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  updateViewport?: () => void;
};
export interface ViewportControllerOptions {
  documentRef?: DocumentPort;
  windowRef?: WindowPort;
  logger?: unknown;
}
export class ViewportController {
  private readonly document: DocumentPort;
  private readonly window: WindowPort;
  private readonly logger: unknown;
  private frame: number | null = null;
  private stickToBottomRequested = false;
  private input: HTMLElement | null = null;
  private installed = false;
  private readonly onViewportResize = (): void => this.scheduleUpdate(true);
  private readonly onViewportScroll = (): void => this.scheduleUpdate(false);
  private readonly onWindowResize = (): void => this.scheduleUpdate(true);
  private readonly onOrientationChange = (): void => this.scheduleUpdate(true);
  private readonly onInputFocus = (): void => this.scheduleUpdate(true);
  private readonly onInputBlur = (): void => this.scheduleUpdate(false);

  constructor({ documentRef = globalThis.document, windowRef = globalThis.window, logger = null }: ViewportControllerOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
  }

  scheduleUpdate(stickToBottom = false): void {
    this.stickToBottomRequested ||= stickToBottom;
    if (this.frame !== null) return;
    const requestFrame = this.window.requestAnimationFrame;
    if (typeof requestFrame !== 'function') {
      const shouldStick = this.stickToBottomRequested;
      this.stickToBottomRequested = false;
      this.update(shouldStick);
      return;
    }
    this.frame = requestFrame.call(this.window, () => {
      this.frame = null;
      const shouldStick = this.stickToBottomRequested;
      this.stickToBottomRequested = false;
      this.update(shouldStick);
    });
  }

  update(stickToBottom = false): void {
    const win = this.window;
    const doc = this.document;
    try {
      const viewport = win.visualViewport;
      const height = Math.max(240, Math.round(viewport?.height || win.innerHeight || doc.documentElement?.clientHeight || 0));
      const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0));
      const heightValue = String(height) + 'px';
      const offsetValue = String(offsetTop) + 'px';
      const style = doc.documentElement?.style;
      if (style?.getPropertyValue?.('--app-height') !== heightValue) style?.setProperty?.('--app-height', heightValue);
      if (style?.getPropertyValue?.('--app-offset-top') !== offsetValue) style?.setProperty?.('--app-offset-top', offsetValue);
    } catch {
      // A detached document or partial test DOM must not break chat startup.
    }
    if (!stickToBottom) return;
    try {
      const input = doc.getElementById?.('messageInput');
      if (!input || doc.activeElement !== input) return;
      const messages = doc.getElementById?.('messages') as ScrollContainerPort | null;
      if (!messages) return;
      const distanceFromBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight;
      if (distanceFromBottom < 120) messages.scrollTop = messages.scrollHeight;
    } catch {
      // Viewport synchronization is best-effort; it must not block messaging.
    }
  }

  install(): void {
    if (this.installed) return;
    this.installed = true;
    const win = this.window;
    const doc = this.document;
    const viewport = win.visualViewport;
    viewport?.addEventListener?.('resize', this.onViewportResize);
    viewport?.addEventListener?.('scroll', this.onViewportScroll);
    win.addEventListener?.('resize', this.onWindowResize);
    win.addEventListener?.('orientationchange', this.onOrientationChange);
    this.input = doc.getElementById?.('messageInput') || null;
    this.input?.addEventListener?.('focus', this.onInputFocus);
    this.input?.addEventListener?.('blur', this.onInputBlur);
    this.update(false);
  }

  bindGlobals(): void {
    this.window.updateViewport = () => this.update(false);
  }

  dispose(): void {
    const win = this.window;
    try {
      const viewport = win.visualViewport;
      viewport?.removeEventListener?.('resize', this.onViewportResize);
      viewport?.removeEventListener?.('scroll', this.onViewportScroll);
      win.removeEventListener?.('resize', this.onWindowResize);
      win.removeEventListener?.('orientationchange', this.onOrientationChange);
      this.input?.removeEventListener?.('focus', this.onInputFocus);
      this.input?.removeEventListener?.('blur', this.onInputBlur);
      this.document.documentElement?.style?.removeProperty?.('--app-height');
      this.document.documentElement?.style?.removeProperty?.('--app-offset-top');
      if (this.frame !== null) win.cancelAnimationFrame?.(this.frame);
      this.frame = null;
      this.stickToBottomRequested = false;
    } catch {
      // Disposal must remain safe during partial app teardown.
    }
    this.installed = false;
    this.input = null;
  }
}

class ViewportController {
  document;
  window;
  logger;
  frame = null;
  stickToBottomRequested = false;
  input = null;
  installed = false;
  onViewportResize = () => this.scheduleUpdate(true);
  onViewportScroll = () => this.scheduleUpdate();
  onWindowResize = () => this.scheduleUpdate(true);
  onOrientationChange = () => this.scheduleUpdate(true);
  onInputFocus = () => this.scheduleUpdate(true);
  onInputBlur = () => this.scheduleUpdate(false);
  constructor({ documentRef = globalThis.document, windowRef = globalThis.window, logger = null } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
  }
  scheduleUpdate(stickToBottom = false) {
    this.stickToBottomRequested ||= stickToBottom;
    if (this.frame !== null) return;
    const requestFrame = this.window.requestAnimationFrame;
    if (typeof requestFrame !== "function") {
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
  update(stickToBottom = false) {
    const win = this.window;
    const doc = this.document;
    try {
      const viewport = win.visualViewport;
      const height = Math.max(240, Math.round(viewport?.height || win.innerHeight || doc.documentElement?.clientHeight || 0));
      const offsetTop = Math.max(0, Math.round(viewport?.offsetTop || 0));
      const heightValue = String(height) + "px";
      const offsetValue = String(offsetTop) + "px";
      const style = doc.documentElement?.style;
      if (style?.getPropertyValue?.("--app-height") !== heightValue) style?.setProperty?.("--app-height", heightValue);
      if (style?.getPropertyValue?.("--app-offset-top") !== offsetValue) style?.setProperty?.("--app-offset-top", offsetValue);
    } catch {
    }
    if (!stickToBottom) return;
    try {
      const input = doc.getElementById?.("messageInput");
      if (!input || doc.activeElement !== input) return;
      const messages = doc.getElementById?.("messages");
      if (!messages) return;
      const distanceFromBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight;
      if (distanceFromBottom < 120) messages.scrollTop = messages.scrollHeight;
    } catch {
    }
  }
  install() {
    if (this.installed) return;
    this.installed = true;
    const win = this.window;
    const doc = this.document;
    const viewport = win.visualViewport;
    viewport?.addEventListener?.("resize", this.onViewportResize);
    viewport?.addEventListener?.("scroll", this.onViewportScroll);
    win.addEventListener?.("resize", this.onWindowResize);
    win.addEventListener?.("orientationchange", this.onOrientationChange);
    this.input = doc.getElementById?.("messageInput") || null;
    this.input?.addEventListener?.("focus", this.onInputFocus);
    this.input?.addEventListener?.("blur", this.onInputBlur);
    this.update(false);
  }
  bindGlobals() {
    this.window.updateViewport = () => this.update(false);
  }
  dispose() {
    const win = this.window;
    try {
      const viewport = win.visualViewport;
      viewport?.removeEventListener?.("resize", this.onViewportResize);
      viewport?.removeEventListener?.("scroll", this.onViewportScroll);
      win.removeEventListener?.("resize", this.onWindowResize);
      win.removeEventListener?.("orientationchange", this.onOrientationChange);
      this.input?.removeEventListener?.("focus", this.onInputFocus);
      this.input?.removeEventListener?.("blur", this.onInputBlur);
      this.document.documentElement?.style?.removeProperty?.("--app-height");
      this.document.documentElement?.style?.removeProperty?.("--app-offset-top");
      if (this.frame !== null) win.cancelAnimationFrame?.(this.frame);
      this.frame = null;
      this.stickToBottomRequested = false;
    } catch {
    }
    this.installed = false;
    this.input = null;
  }
}
export {
  ViewportController
};

/**
 * Mobile visualViewport: --app-height and stick-to-bottom near end of messages.
 */
export class ViewportController {
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    logger = null
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.logger = logger;
    this._frame = null;
    this._onUpdate = () => this.scheduleUpdate();
    this._onOrientationChange = () => this.scheduleUpdate();
    // visualViewport emits resize/scroll while the Android keyboard animates.
    // Coalesce those events to one layout read/write per animation frame.
    this._onInputFocus = () => this.scheduleUpdate();
    this._onInputBlur = () => this.scheduleUpdate();
    this._input = null;
    this._installed = false;
  }

  scheduleUpdate() {
    if (this._frame != null) return;
    const raf = this.window?.requestAnimationFrame;
    if (typeof raf !== 'function') {
      this.update();
      return;
    }
    this._frame = raf.call(this.window, () => {
      this._frame = null;
      this.update();
    });
  }

  update() {
    const win = this.window;
    const doc = this.document;
    try {
      const vv = win.visualViewport;
      const h = Math.max(240, Math.round(vv?.height || win.innerHeight || doc.documentElement?.clientHeight || 0));
      const offsetTop = Math.max(0, Math.round(vv?.offsetTop || 0));
      const heightValue = String(h) + 'px';
      const offsetValue = String(offsetTop) + 'px';
      if (doc.documentElement.style.getPropertyValue?.('--app-height') !== heightValue) {
        doc.documentElement.style.setProperty('--app-height', heightValue);
      }
      if (doc.documentElement.style.getPropertyValue?.('--app-offset-top') !== offsetValue) {
        doc.documentElement.style.setProperty('--app-offset-top', offsetValue);
      }
    } catch { /* ignore */ }

    try {
      const input = doc.getElementById?.('messageInput');
      if (doc.activeElement !== input) return;
      const messages = doc.getElementById?.('messages');
      if (!messages) return;
      const nearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 120;
      if (nearBottom) messages.scrollTop = messages.scrollHeight;
    } catch { /* ignore */ }
  }

  install() {
    if (this._installed) return;
    this._installed = true;
    const win = this.window;
    const doc = this.document;
    if (win.visualViewport) {
      win.visualViewport.addEventListener('resize', this._onUpdate);
      win.visualViewport.addEventListener('scroll', this._onUpdate);
    }
    win.addEventListener('resize', this._onUpdate);
    win.addEventListener('orientationchange', this._onOrientationChange);
    this._input = doc.getElementById?.('messageInput') || null;
    this._input?.addEventListener?.('focus', this._onInputFocus);
    this._input?.addEventListener?.('blur', this._onInputBlur);
    this.update();
  }

  bindGlobals() {
    const win = this.window;
    win.__RIM_VIEWPORT_OWNED = true;
    win.updateViewport = () => this.update();
  }

  dispose() {
    const win = this.window;
    try {
      win.visualViewport?.removeEventListener?.('resize', this._onUpdate);
      win.visualViewport?.removeEventListener?.('scroll', this._onUpdate);
      win.removeEventListener?.('resize', this._onUpdate);
      win.removeEventListener?.('orientationchange', this._onOrientationChange);
      this._input?.removeEventListener?.('focus', this._onInputFocus);
      this._input?.removeEventListener?.('blur', this._onInputBlur);
      this.document.documentElement?.style?.removeProperty?.('--app-height');
      this.document.documentElement?.style?.removeProperty?.('--app-offset-top');
      if (this._frame != null) win.cancelAnimationFrame?.(this._frame);
      this._frame = null;
      win.__RIM_VIEWPORT_OWNED = false;
    } catch { /* ignore */ }
    this._installed = false;
    this._input = null;
  }
}

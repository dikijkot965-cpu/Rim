import { resolveConnectionStatus } from '../domain/connection.js';
/**
 * Mirrors browser connectivity and the active Realtime channel lifecycle.
 * navigator.onLine is only a network hint; channel status is the transport signal.
 */
export class ConnectionStatusController {
  document;
  window;
  statusElementId;
  logger;
  reconnecting = false;
  bound = false;
  onlineBound = false;
  offlineBound = false;
  onOnline = () => {
    this.refresh();
  };
  onOffline = () => {
    this.reconnecting = true;
    this.refresh();
  };
  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    statusElementId = 'chatHeadStatus',
    logger = null
  } = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.statusElementId = statusElementId;
    this.logger = logger;
  }
  warn(event, error) {
    try {
      this.logger?.warn?.(event, error);
    } catch {
    }
  }
  snapshot() {
    let online = null;
    try {
      const value = this.window?.navigator?.onLine;
      if (typeof value === 'boolean') online = value;
    } catch {
      online = null;
    }
    return { online, reconnecting: this.reconnecting };
  }
  refresh() {
    const resolved = resolveConnectionStatus(this.snapshot());
    const element = this.document?.getElementById?.(this.statusElementId);
    if (element) {
      element.textContent = resolved.label;
      element.dataset.rimConnection = resolved.status;
      element.dataset.rimConnectionSeverity = resolved.severity;
    }
    return resolved;
  }
  markReconnecting(value = true) {
    this.reconnecting = Boolean(value);
    return this.refresh();
  }
  bind() {
    if (this.bound) return this.refresh();
    const add = this.window?.addEventListener;
    const remove = this.window?.removeEventListener;
    if (typeof add !== 'function' || typeof remove !== 'function') return this.refresh();
    let onlineAttached = false;
    try {
      add.call(this.window, 'online', this.onOnline);
      onlineAttached = true;
      add.call(this.window, 'offline', this.onOffline);
      this.bound = true;
    } catch (error) {
      if (onlineAttached) {
        try {
          remove.call(this.window, 'online', this.onOnline);
        } catch (cleanupError) {
          this.warn('connection.bind.rollback.failed', cleanupError);
        }
      }
      this.bound = false;
      this.warn('connection.bind.failed', error);
    }
    return this.refresh();
  }
  dispose() {
    if (!this.bound) return;
    this.bound = false;
    const remove = this.window?.removeEventListener;
    if (typeof remove !== 'function') return;
    try {
      remove.call(this.window, 'online', this.onOnline);
    } catch (error) {
      this.warn('connection.dispose.online.failed', error);
    }
    try {
      remove.call(this.window, 'offline', this.onOffline);
    } catch (error) {
      this.warn('connection.dispose.offline.failed', error);
    }
  }
}

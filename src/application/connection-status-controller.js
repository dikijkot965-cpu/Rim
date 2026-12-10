import { resolveConnectionStatus } from '../domain/connection.js';

/**
 * Mirrors browser connectivity and the active Realtime channel lifecycle.
 * navigator.onLine is only a network hint; channel status is the transport signal.
 */
export class ConnectionStatusController {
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
    this.reconnecting = false;
    this.bound = false;
    this._onOnline = () => {
      // The browser is reachable again, but the Realtime channel must confirm recovery.
      this.refresh();
    };
    this._onOffline = () => {
      // Stay in reconnecting state after the browser comes back online until Realtime confirms SUBSCRIBED.
      this.reconnecting = true;
      this.refresh();
    };
  }

  snapshot() {
    let online = null;
    try {
      if (typeof this.window?.navigator?.onLine === 'boolean') {
        online = this.window.navigator.onLine;
      }
    } catch {
      online = null;
    }
    return { online, reconnecting: this.reconnecting };
  }

  refresh() {
    const resolved = resolveConnectionStatus(this.snapshot());
    const el = this.document?.getElementById?.(this.statusElementId);
    if (el) {
      el.textContent = resolved.label;
      el.dataset.rimConnection = resolved.status;
      el.dataset.rimConnectionSeverity = resolved.severity;
    }
    return resolved;
  }

  markReconnecting(value = true) {
    this.reconnecting = Boolean(value);
    return this.refresh();
  }

  bind() {
    if (this.bound) return this.refresh();
    try {
      this.window?.addEventListener?.('online', this._onOnline);
      this.window?.addEventListener?.('offline', this._onOffline);
      this.bound = true;
    } catch (error) {
      this.logger?.warn?.('connection.bind.failed', error);
    }
    return this.refresh();
  }

  dispose() {
    if (!this.bound) return;
    try {
      this.window?.removeEventListener?.('online', this._onOnline);
      this.window?.removeEventListener?.('offline', this._onOffline);
    } catch { /* ignore */ }
    this.bound = false;
  }
}

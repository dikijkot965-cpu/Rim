import { resolveConnectionStatus, type ConnectionStatusView } from '../domain/connection.js';

export interface ConnectionStatusElement {
  textContent: string | null;
  dataset: Record<string, string | undefined>;
}

export interface ConnectionStatusDocumentPort {
  getElementById?(id: string): ConnectionStatusElement | null;
}

export interface ConnectionStatusWindowPort {
  readonly navigator?: { readonly onLine?: unknown };
  addEventListener?(type: 'online' | 'offline', listener: () => void): void;
  removeEventListener?(type: 'online' | 'offline', listener: () => void): void;
}

export interface ConnectionStatusLoggerPort {
  warn?(event: string, error: unknown): void;
}

export interface ConnectionStatusControllerOptions {
  readonly documentRef?: ConnectionStatusDocumentPort;
  readonly windowRef?: ConnectionStatusWindowPort;
  readonly statusElementId?: string;
  readonly logger?: ConnectionStatusLoggerPort | null;
}

/**
 * Mirrors browser connectivity and the active Realtime channel lifecycle.
 * navigator.onLine is only a network hint; channel status is the transport signal.
 */
export class ConnectionStatusController {
  private readonly document: ConnectionStatusDocumentPort | undefined;
  private readonly window: ConnectionStatusWindowPort | undefined;
  private readonly statusElementId: string;
  private readonly logger: ConnectionStatusLoggerPort | null | undefined;
  private reconnecting = false;
  private bound = false;
  private onlineBound = false;
  private offlineBound = false;
  private readonly onOnline = (): void => {
    // The browser is reachable again, but the Realtime channel must confirm recovery.
    this.refresh();
  };
  private readonly onOffline = (): void => {
    // Stay in reconnecting state after the browser comes back online until Realtime confirms SUBSCRIBED.
    this.reconnecting = true;
    this.refresh();
  };

  constructor({
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    statusElementId = 'chatHeadStatus',
    logger = null
  }: ConnectionStatusControllerOptions = {}) {
    this.document = documentRef;
    this.window = windowRef;
    this.statusElementId = statusElementId;
    this.logger = logger;
  }

  private warn(event: string, error: unknown): void {
    try { this.logger?.warn?.(event, error); } catch { /* logging must not break lifecycle cleanup */ }
  }

  snapshot(): { readonly online: boolean | null; readonly reconnecting: boolean } {
    let online: boolean | null = null;
    try {
      const value = this.window?.navigator?.onLine;
      if (typeof value === 'boolean') online = value;
    } catch {
      online = null;
    }
    return { online, reconnecting: this.reconnecting };
  }

  refresh(): ConnectionStatusView {
    const resolved = resolveConnectionStatus(this.snapshot());
    const element = this.document?.getElementById?.(this.statusElementId);
    if (element) {
      element.textContent = resolved.label;
      element.dataset.rimConnection = resolved.status;
      element.dataset.rimConnectionSeverity = resolved.severity;
    }
    return resolved;
  }

  markReconnecting(value = true): ConnectionStatusView {
    this.reconnecting = Boolean(value);
    return this.refresh();
  }

  bind(): ConnectionStatusView {
    if (this.bound) return this.refresh();
    // A previous rollback may have failed. Retry cleanup before registering again.
    if (this.onlineBound || this.offlineBound) this.dispose();
    if (this.onlineBound || this.offlineBound) return this.refresh();
    const add = this.window?.addEventListener;
    const remove = this.window?.removeEventListener;
    if (typeof add !== 'function' || typeof remove !== 'function') return this.refresh();

    try {
      add.call(this.window, 'online', this.onOnline);
      this.onlineBound = true;
      add.call(this.window, 'offline', this.onOffline);
      this.offlineBound = true;
      this.bound = true;
    } catch (error) {
      // Binding is atomic where the host permits rollback. Retain flags for any
      // listener whose removal failed so dispose() can retry instead of leaking it.
      if (this.offlineBound) {
        try { remove.call(this.window, 'offline', this.onOffline); this.offlineBound = false; }
        catch (cleanupError) { this.warn('connection.bind.rollback.failed', cleanupError); }
      }
      if (this.onlineBound) {
        try { remove.call(this.window, 'online', this.onOnline); this.onlineBound = false; }
        catch (cleanupError) { this.warn('connection.bind.rollback.failed', cleanupError); }
      }
      this.bound = false;
      this.warn('connection.bind.failed', error);
    }
    return this.refresh();
  }

  dispose(): void {
    if (!this.onlineBound && !this.offlineBound) {
      this.bound = false;
      return;
    }
    this.bound = false;
    const remove = this.window?.removeEventListener;
    if (typeof remove !== 'function') return;
    // Attempt both removals independently; retain failed removals for a later retry.
    if (this.onlineBound) {
      try { remove.call(this.window, 'online', this.onOnline); this.onlineBound = false; }
      catch (error) { this.warn('connection.dispose.online.failed', error); }
    }
    if (this.offlineBound) {
      try { remove.call(this.window, 'offline', this.onOffline); this.offlineBound = false; }
      catch (error) { this.warn('connection.dispose.offline.failed', error); }
    }
  }
}

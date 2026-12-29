/**
 * Composition boundary for the remaining classic bootstrap entrypoints.
 * Rendering and data loading are owned by modular controllers; the classic
 * implementation is retained only for initializeApp's auth/session startup.
 */
import { LegacyEntrypointRegistry, type LegacyEntrypointTarget, type LegacyFunction } from '../application/legacy-entrypoint-registry.js';

export interface LegacyConversationListPort {
  paintList(): void;
  refresh(): Promise<unknown>;
  load(): Promise<unknown>;
}
export interface LegacyConversationStatePort {
  sort(): void;
  hydrateActivity(): Promise<unknown>;
  refreshUnread(): Promise<unknown>;
  startRealtime(): Promise<unknown>;
  markActiveConversationRead(): unknown;
}
export interface LegacyMessageListPort { render(): Promise<unknown>; }
export interface LegacyMessageDecorationsPort { decorate(): unknown; }
export interface LegacyReadReceiptsPort { render(): unknown; }
export interface LegacySurfaceLogger {
  info?: (event: string, details?: Record<string, unknown>) => void;
  warn?: (event: string, details?: Record<string, unknown>) => void;
  error?: (event: string, error: unknown) => void;
}
export interface LegacySurfaceLifecycle {
  add?: (dispose: () => unknown) => unknown;
}
export interface LegacySurfaceWindow extends LegacyEntrypointTarget {
  markConversationRead?: LegacyFunction;
}
export interface LegacyEntrypointSurfaceOptions {
  readonly conversationList: LegacyConversationListPort;
  readonly conversationState: LegacyConversationStatePort;
  readonly messageListRenderer: LegacyMessageListPort;
  readonly messageDecorations: LegacyMessageDecorationsPort;
  readonly readReceipts: LegacyReadReceiptsPort;
  readonly logger?: LegacySurfaceLogger | null;
  readonly lifecycle?: LegacySurfaceLifecycle | null;
  readonly windowRef?: LegacySurfaceWindow | null;
  readonly container?: unknown;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? 'Unknown error');
}

export function bindLegacyEntrypointSurface({
  conversationList,
  conversationState,
  messageListRenderer,
  messageDecorations,
  readReceipts,
  logger,
  lifecycle,
  windowRef = globalThis.window as unknown as LegacySurfaceWindow
}: LegacyEntrypointSurfaceOptions = {} as LegacyEntrypointSurfaceOptions) {
  const win = windowRef as LegacySurfaceWindow;
  const entrypoints = new LegacyEntrypointRegistry(win as LegacyEntrypointTarget);
  lifecycle?.add?.(() => entrypoints.dispose());

  entrypoints.wrap('renderConversationList', () => function (this: unknown): void {
    conversationState.sort();
    conversationList.paintList();
    void conversationList.refresh().catch(error => {
      logger?.warn?.('chat.list.enrich.failed', { message: errorMessage(error) });
    });
  });

  entrypoints.wrap('loadConversations', () => async function (this: unknown): Promise<unknown> {
    try {
      const result = await conversationList.load();
      await conversationState.hydrateActivity();
      conversationState.sort();
      await conversationState.refreshUnread();
      return result;
    } catch (error) {
      logger?.error?.('conversations.list.modular.load.failed', error);
      throw error;
    }
  });

  entrypoints.wrap('initializeApp', original => async function (this: unknown, ...args: any[]): Promise<unknown> {
    const result = await original.apply(this, args);
    await conversationState.startRealtime();
    return result;
  });

  entrypoints.wrap('renderMessages', () => async function (this: unknown): Promise<void> {
    // Message text is the critical path. Reactions, attachment URLs and receipts run in the background.
    await messageListRenderer.render();
    try { Promise.resolve(messageDecorations.decorate()).catch(error => logger?.warn?.('messages.decorations.background.failed', { message: errorMessage(error) })); }
    catch (error) { logger?.warn?.('messages.decorations.start.failed', { message: errorMessage(error) }); }
    try { Promise.resolve(readReceipts.render()).catch(error => logger?.warn?.('messages.receipts.background.failed', { message: errorMessage(error) })); }
    catch (error) { logger?.warn?.('messages.receipts.start.failed', { message: errorMessage(error) }); }
  });

  const previousMarkRead = win.markConversationRead;
  const markRead = () => conversationState.markActiveConversationRead();
  win.markConversationRead = markRead;
  lifecycle?.add?.(() => {
    if (win.markConversationRead === markRead) {
      if (typeof previousMarkRead === 'function') win.markConversationRead = previousMarkRead;
      else delete win.markConversationRead;
    }
  });

  logger?.info?.('composition.modularEntrypoints.bound', {});
  return { entrypoints };
}

/**
 * Composition: conversation navigation tokens + modular open path + coordinator wrap.
 */
import { ConversationNavigationController } from '../application/conversation-navigation-controller.js';
import { ConversationOpenService } from '../application/conversation-open-service.js';
import { ConversationOpenCoordinator } from '../application/conversation-open-coordinator.js';
import { paintDirectPeerHeader } from '../application/paint-direct-peer-header.js';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.js';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';
import type { OpenConversationRecord, OpenConversationUser, OpenConversationShell } from '../application/conversation-open-service.ts';
import type { PaintDirectPeerHeaderOptions } from '../application/paint-direct-peer-header.ts';
import type { AuthStateClient } from '../core/auth-state-subscription.ts';


export interface ConversationOpenSurfaceConversation extends OpenConversationRecord {
  readonly is_secret?: boolean;
  readonly e2e_mode?: string;
}

export interface ConversationOpenSurfaceUser extends OpenConversationUser {}

export type ConversationOpenSurfaceRepositoryResult =
  | { readonly ok: true; readonly value: ConversationOpenSurfaceConversation }
  | { readonly ok: false; readonly error: unknown };

export interface ConversationOpenSurfaceRepository {
  getAccessibleConversation(
    conversationId: string | number,
    userId: string | number
  ): Promise<ConversationOpenSurfaceRepositoryResult>;
}

export interface ConversationOpenSurfaceLogger {
  info?(event: string, details?: Record<string, unknown>): unknown;
  warn?(event: string, details?: Record<string, unknown>): unknown;
  error?(event: string, error: unknown, details?: Record<string, unknown>): unknown;
}

export interface ConversationOpenSurfaceWindow extends GlobalLeaseTarget {
  document?: Document;
  localStorage?: Storage;
  cancelReply?: () => unknown;
  resizeComposer?: (composer: HTMLInputElement | HTMLTextAreaElement) => unknown;
  rimResolveConversationForOpen?: (
    conversationId: string | number,
    userId: string | number
  ) => ConversationOpenSurfaceConversation | Promise<ConversationOpenSurfaceConversation>;
  rimTrackEvent?: (event: string, payload: unknown) => unknown | PromiseLike<unknown>;
  rimResetConversationTimeline?: () => unknown | PromiseLike<unknown>;
  showSection?: (section: string) => unknown;
  __RIM_BACK_TO_CHATS_OWNED?: boolean;
  backToChats?: (...args: unknown[]) => unknown;
}

export interface ConversationOpenSurfaceLifecycle {
  readonly disposed?: boolean;
  add(disposer: () => void): unknown;
}

export interface ConversationOpenSurfaceContainer {
  value?(token: string, value: unknown): unknown;
}

export interface ConversationOpenSurfaceEntrypoints {
  wrap(name: string, factory: () => (id: string, ...args: unknown[]) => unknown): unknown;
}

export interface ConversationOpenSurfaceReadReceipts {
  bind(conversationId: string | number | null): unknown | PromiseLike<unknown>;
  unbind?(): unknown | PromiseLike<unknown>;
}

export interface ConversationOpenSurfaceTypingPresence {
  bind(conversation: ConversationOpenSurfaceConversation): unknown | PromiseLike<unknown>;
  unbind?(): unknown | PromiseLike<unknown>;
}

export interface ConversationOpenSurfaceEvents {
  emit(
    event: 'conversation.opened' | 'chat.opened',
    payload: { readonly conversation: ConversationOpenSurfaceConversation; readonly peer?: unknown }
  ): unknown;
}

export interface BindConversationOpenSurfaceOptions {
  readonly repository: ConversationOpenSurfaceRepository;
  readonly conversationShell?: (OpenConversationShell & { closeMobileShell?(): unknown }) | null;
  readonly getUser: () => ConversationOpenSurfaceUser | null | undefined;
  readonly getConversations: () => readonly ConversationOpenSurfaceConversation[];
  readonly setConversations: (conversations: ConversationOpenSurfaceConversation[]) => void;
  readonly getActiveConversation: () => ConversationOpenSurfaceConversation | null;
  readonly setActiveConversation: (conversation: ConversationOpenSurfaceConversation | null) => void;
  readonly setReplyTarget: (target: unknown) => void;
  readonly resolveChatHeader: PaintDirectPeerHeaderOptions['resolveChatHeader'];
  readonly applyPeerAvatar?: PaintDirectPeerHeaderOptions['applyPeerAvatar'];
  readonly getHeaderSequence?: () => number;
  readonly setHeaderSequence?: (sequence: number) => void;
  readonly onBeforeOpen?: (context: { readonly sequence: number }) => boolean | Promise<boolean>;
  readonly afterBindings?: (context: {
    readonly id: string | number;
    readonly sequence: number;
    readonly isCurrent: () => boolean;
    readonly activeAfterOpen: ConversationOpenSurfaceConversation | null;
  }) => unknown | Promise<unknown>;
  readonly readReceipts?: ConversationOpenSurfaceReadReceipts;
  readonly typingPresence?: ConversationOpenSurfaceTypingPresence;
  readonly events?: ConversationOpenSurfaceEvents;
  readonly client?: AuthStateClient | null;
  readonly loadMessages?: (conversationId: string | number) => unknown | Promise<unknown>;
  readonly subscribeMessages?: (options: { readonly force: true }) => unknown | Promise<unknown>;
  readonly markRead?: () => unknown | Promise<unknown>;
  readonly cancelReply?: () => unknown;
  readonly resizeComposer?: (composer: HTMLInputElement | HTMLTextAreaElement) => unknown;
  readonly draftStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  readonly notify?: (message: string) => unknown;
  readonly logger?: ConversationOpenSurfaceLogger | null;
  readonly container?: ConversationOpenSurfaceContainer | null;
  readonly lifecycle?: ConversationOpenSurfaceLifecycle | null;
  readonly entrypoints?: ConversationOpenSurfaceEntrypoints | null;
  readonly renderConversationList?: () => unknown;
  readonly documentRef?: Document;
  readonly windowRef?: ConversationOpenSurfaceWindow;
}

export function bindConversationOpenSurface({
  repository,
  conversationShell,
  getUser,
  getConversations,
  setConversations,
  getActiveConversation,
  setActiveConversation,
  setReplyTarget,
  resolveChatHeader,
  applyPeerAvatar,
  getHeaderSequence,
  setHeaderSequence,
  onBeforeOpen = async () => true,
  afterBindings = async () => {},
  readReceipts,
  typingPresence,
  events,
  client,
  loadMessages,
  subscribeMessages,
  markRead,
  cancelReply,
  resizeComposer,
  draftStorage,
  notify,
  logger,
  container,
  lifecycle,
  entrypoints,
  renderConversationList,
  documentRef = globalThis.document,
  windowRef = globalThis.window as unknown as ConversationOpenSurfaceWindow
}: BindConversationOpenSurfaceOptions = {} as BindConversationOpenSurfaceOptions) {
  const win = windowRef;
  const cancelReplyHandler = cancelReply || (() => win.cancelReply?.());
  const resizeComposerHandler = resizeComposer || ((composer: HTMLInputElement | HTMLTextAreaElement) => win.resizeComposer?.(composer));
  const globalCleanups: Array<() => void> = [];
  const bindGlobal = (key: string, handler: unknown): void => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const conversationNavigation = new ConversationNavigationController({
    getActiveConversation,
    setActiveConversation,
    setReplyTarget,
    onCommit: (conversation, previousConversation) => {
      cancelReplyHandler();
      if (String(previousConversation?.id || '') === String(conversation?.id || '')) return;
      const composer = documentRef?.getElementById?.('messageInput') as HTMLInputElement | HTMLTextAreaElement | null | undefined;
      if (!composer) return;
      const ownerId = String(getUser?.()?.id || '');
      const storage = draftStorage || win.localStorage || globalThis.localStorage;
      const keyFor = (conversationId: string | number | undefined) => ownerId && conversationId
        ? 'rim.chat.draft.v1:' + encodeURIComponent(ownerId) + ':' + encodeURIComponent(String(conversationId))
        : null;
      const previousKey = keyFor(previousConversation?.id);
      if (previousKey) {
        try {
          const previousDraft = String(composer.value || '');
          if (previousDraft.trim()) storage?.setItem(previousKey, previousDraft);
          else storage?.removeItem(previousKey);
        } catch (error: unknown) {
          logger?.warn?.('chat.draft.persist.failed', { conversationId: previousConversation?.id, message: (error as { readonly message?: unknown })?.message || String(error) });
        }
      }
      const nextKey = keyFor(conversation?.id);
      try { composer.value = nextKey ? String(storage?.getItem(nextKey) || '') : ''; }
      catch (error: unknown) {
        composer.value = '';
        logger?.warn?.('chat.draft.restore.failed', { conversationId: conversation?.id, message: (error as { readonly message?: unknown })?.message || String(error) });
      }
      composer.style.height = '42px';
      resizeComposerHandler(composer);
    },
    logger
  });
  container?.value?.('conversationNavigation', conversationNavigation);
  bindGlobal('rimBeginConversationNavigation', (id: string | number) => conversationNavigation.begin(id));
  bindGlobal('rimIsConversationNavigationCurrent', (token: unknown) => conversationNavigation.isCurrent(token as Parameters<typeof conversationNavigation.isCurrent>[0]));
  bindGlobal('rimCommitConversationSelection', (token: unknown, conversation: ConversationOpenSurfaceConversation) =>
    conversationNavigation.commit(token as Parameters<typeof conversationNavigation.commit>[0], conversation));
  lifecycle?.add?.(() => conversationNavigation.dispose());
  const unsubscribeNavigationAuth = bindAuthStateSubscription(client, event => {
    if (lifecycle?.disposed || event !== 'SIGNED_OUT') return;
    conversationNavigation.invalidate();
    // A signed-out account must not retain conversation-scoped Realtime
    // subscriptions. Start both cleanups immediately; auth callbacks are sync.
    for (const [label, cleanup] of ([
      ['typing', () => typingPresence?.unbind?.()],
      ['read_receipts', () => readReceipts?.unbind?.()]
    ] as Array<[string, () => unknown]>)) {
      try {
        Promise.resolve(cleanup()).catch(error => logger?.warn?.('auth.signout.conversation_cleanup.failed', {
          label, message: (error as { readonly message?: unknown })?.message || String(error)
        }));
      } catch (error: unknown) {
        logger?.warn?.('auth.signout.conversation_cleanup.failed', {
          label, message: (error as { readonly message?: unknown })?.message || String(error)
        });
      }
    }
  }, logger, 'conversation-navigation');
  lifecycle?.add?.(() => unsubscribeNavigationAuth?.());

  const conversationOpenService = new ConversationOpenService({
    getUser,
    getConversations,
    setConversations,
    resolveConversation: async (conversationId: string | number, userId: string | number) => {
      if (typeof win.rimResolveConversationForOpen === 'function') {
        return win.rimResolveConversationForOpen(conversationId, userId);
      }
      const result = await repository.getAccessibleConversation(conversationId, userId);
      if (!result.ok) throw result.error;
      return result.value;
    },
    beginNavigation: (id: string | number) => conversationNavigation.begin(id),
    isNavigationCurrent: (token: unknown) => conversationNavigation.isCurrent(token as Parameters<typeof conversationNavigation.isCurrent>[0]),
    commitSelection: (token: unknown, conversation: OpenConversationRecord) => conversationNavigation.commit(token as Parameters<typeof conversationNavigation.commit>[0], conversation),
    shell: conversationShell,
    loadMessages: async (conversation: OpenConversationRecord) => {
      const active = getActiveConversation();
      if (conversation?.id && String(active?.id ?? '') !== String(conversation.id)) {
        throw new Error('Активная переписка изменилась до загрузки истории.');
      }
      if (typeof loadMessages !== 'function') {
        throw new Error('Модуль истории сообщений не подключён.');
      }
      return loadMessages(conversation?.id);
    },
    subscribeMessages,
    markRead,
    cancelReply,
    notify,
    renderConversationList,
    trackOpen: async (payload: { readonly conversation_id: string | number; readonly type?: string }) => {
      try { await win.rimTrackEvent?.('conversation_open', payload); } catch { /* ignore */ }
    },
    documentRef,
    logger
  });
  container?.value?.('conversationOpenService', conversationOpenService);
  const conversationOpen = new ConversationOpenCoordinator({
    beforeOpen: async ({ sequence }) => {
      if (typeof setHeaderSequence === 'function') setHeaderSequence(sequence);
      return onBeforeOpen({ sequence });
    },
    afterOpen: async ({ id, sequence, isCurrent }) => {
      if (!isCurrent()) return;
      const activeAfterOpen = getActiveConversation?.();
      const chatWindow = documentRef?.getElementById?.('chatWindow');
      const isSecretConversation = activeAfterOpen?.is_secret === true || activeAfterOpen?.e2e_mode === 'required';
      chatWindow?.classList?.toggle('rim-secret-chat-open', Boolean(isSecretConversation));
      if (chatWindow?.dataset) chatWindow.dataset.rimE2E = isSecretConversation ? 'required' : 'off';
      await readReceipts?.bind?.(activeAfterOpen?.id || null);
      if (!isCurrent()) return;
      if (activeAfterOpen) await typingPresence?.bind?.(activeAfterOpen);
      if (!isCurrent()) return;

      await afterBindings?.({ id, sequence, isCurrent, activeAfterOpen });

      const state = getActiveConversation();
      if (state) events?.emit?.('conversation.opened', { conversation: state });
      if (state?.type !== 'direct') return;
      const resolved = await paintDirectPeerHeader({
        conversation: state,
        user: getUser?.(),
        repository,
        resolveChatHeader,
        applyPeerAvatar,
        documentRef,
        windowRef: win,
        isCurrent: () =>
          isCurrent() &&
          String(getActiveConversation()?.id) === String(state.id),
        sequence,
        logger
      });
      if (resolved && isCurrent()) {
        events?.emit?.('chat.opened', { conversation: state, peer: resolved.peer });
      }
    },
    logger
  });
  container?.value?.('conversationOpen', conversationOpen);
  lifecycle?.add?.(() => conversationOpen.dispose());

  entrypoints?.wrap?.('openConversation', () => function (id: string) {
    return conversationOpen.open({ id, opener: targetId => conversationOpenService.open(targetId) });
  });

  
  const appEl = () => documentRef?.getElementById?.('app') || win.document?.getElementById?.('app');
  const previousBackToChatsOwned = win.__RIM_BACK_TO_CHATS_OWNED;
  win.__RIM_BACK_TO_CHATS_OWNED = true;
  const backToChats = (...a: unknown[]) => {
    // Back to the list is a navigation boundary: invalidate pending opens and
    // release the current timeline so reopening the same DM gets a fresh cycle.
    conversationOpen.invalidate();
    conversationNavigation.invalidate();
    try {
      const reset = win.rimResetConversationTimeline?.() as { catch?: (handler: (error: unknown) => void) => unknown } | undefined;
      if (reset && typeof reset.catch === 'function') {
        reset.catch(error => logger?.warn?.('chat.timeline.back.reset.failed', { message: (error as { readonly message?: unknown })?.message }));
      }
    } catch (error: unknown) {
      logger?.warn?.('chat.timeline.back.reset.failed', { message: (error as { readonly message?: unknown })?.message });
    }
    // A hidden conversation must not remain the active read/typing target.
    // Otherwise its incoming messages are incorrectly treated as already read
    // while the user is looking at the chat list.
    try { cancelReply?.(); } catch { /* optional composer cleanup */ }
    try { setReplyTarget?.(null); setActiveConversation?.(null); } catch (error: unknown) {
      logger?.warn?.('chat.navigation.back.clear_state.failed', { message: (error as { readonly message?: unknown })?.message || String(error) });
    }
    for (const [label, cleanup] of ([
      ['typing', () => typingPresence?.unbind?.()],
      ['read_receipts', () => readReceipts?.unbind?.()]
    ] as Array<[string, () => unknown]>)) {
      try {
        const pending = cleanup() as { catch?: (handler: (error: unknown) => void) => unknown } | undefined;
        if (pending && typeof pending.catch === 'function') {
          pending.catch(error => logger?.warn?.('chat.navigation.back.cleanup.failed', { label, message: (error as { readonly message?: unknown })?.message || String(error) }));
        }
      } catch (error: unknown) {
        logger?.warn?.('chat.navigation.back.cleanup.failed', { label, message: (error as { readonly message?: unknown })?.message || String(error) });
      }
    }
    try { conversationShell?.closeMobileShell?.(); } catch { /* detached shell */ }
    // The section controller is the canonical owner of the chat/list layout.
    // Calling it also clears the "open" class, which the previous back handler
    // left behind and which could keep the chat pane mounted over the list.
    try { win.showSection?.('chats'); } catch (error: unknown) {
      logger?.warn?.('chat.navigation.back_to_list.failed', { message: (error as { readonly message?: unknown })?.message || String(error) });
    }
    try { appEl()?.classList.remove('rim-chat-focus'); } catch {}
    try { documentRef?.getElementById?.('chatWindow')?.classList.remove('open', 'mobile-active'); } catch { /* detached shell */ }
    try { documentRef?.getElementById?.('sidebar')?.classList.remove('mobile-hidden'); } catch { /* detached shell */ }
    return true;
  };
  bindGlobal('backToChats', backToChats);
  // After modular open, focus chat chrome.
  const markFocus = (): void => { try { appEl()?.classList.add('rim-chat-focus'); } catch {} };
  bindGlobal('__rimMarkChatFocus', markFocus);
  lifecycle?.add?.(() => {
    if (win.backToChats === backToChats) {
      if (previousBackToChatsOwned === undefined) delete win.__RIM_BACK_TO_CHATS_OWNED;
      else win.__RIM_BACK_TO_CHATS_OWNED = previousBackToChatsOwned;
    }
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.('composition.conversationOpenSurface.bound', {});
  return { conversationNavigation, conversationOpenService, conversationOpen };
}

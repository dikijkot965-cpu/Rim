/**
 * Composition: conversation navigation tokens + modular open path + coordinator wrap.
 */
import { ConversationNavigationController } from '../application/conversation-navigation-controller.js';
import { ConversationOpenService } from '../application/conversation-open-service.js';
import { ConversationOpenCoordinator } from '../application/conversation-open-coordinator.js';
import { paintDirectPeerHeader } from '../application/paint-direct-peer-header.js';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.js';

/**
 * @param {object} deps
 */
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
  notify,
  logger,
  container,
  lifecycle,
  entrypoints,
  renderConversationList,
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;

  const conversationNavigation = new ConversationNavigationController({
    getActiveConversation,
    setActiveConversation,
    setReplyTarget,
    onCommit: (conversation, previousConversation) => {
      win.cancelReply?.();
      if (String(previousConversation?.id || '') === String(conversation?.id || '')) return;
      const composer = documentRef?.getElementById?.('messageInput');
      if (!composer) return;
      const ownerId = String(getUser?.()?.id || '');
      const storage = win.localStorage || globalThis.localStorage;
      const keyFor = conversationId => ownerId && conversationId
        ? 'rim.chat.draft.v1:' + encodeURIComponent(ownerId) + ':' + encodeURIComponent(String(conversationId))
        : null;
      const previousKey = keyFor(previousConversation?.id);
      if (previousKey) {
        try {
          const previousDraft = String(composer.value || '');
          if (previousDraft.trim()) storage?.setItem(previousKey, previousDraft);
          else storage?.removeItem(previousKey);
        } catch (error) {
          logger?.warn?.('chat.draft.persist.failed', { conversationId: previousConversation.id, message: error?.message || String(error) });
        }
      }
      const nextKey = keyFor(conversation?.id);
      try { composer.value = nextKey ? String(storage?.getItem(nextKey) || '') : ''; }
      catch (error) {
        composer.value = '';
        logger?.warn?.('chat.draft.restore.failed', { conversationId: conversation?.id, message: error?.message || String(error) });
      }
      composer.style.height = '42px';
      win.resizeComposer?.(composer);
    },
    logger
  });
  container?.value?.('conversationNavigation', conversationNavigation);
  win.rimBeginConversationNavigation = id => conversationNavigation.begin(id);
  win.rimIsConversationNavigationCurrent = token => conversationNavigation.isCurrent(token);
  win.rimCommitConversationSelection = (token, conversation) =>
    conversationNavigation.commit(token, conversation);
  lifecycle?.add?.(() => conversationNavigation.dispose());
  const unsubscribeNavigationAuth = bindAuthStateSubscription(client, event => {
    if (lifecycle?.disposed || event !== 'SIGNED_OUT') return;
    conversationNavigation.invalidate();
    // A signed-out account must not retain conversation-scoped Realtime
    // subscriptions. Start both cleanups immediately; auth callbacks are sync.
    for (const [label, cleanup] of [
      ['typing', () => typingPresence?.unbind?.()],
      ['read_receipts', () => readReceipts?.unbind?.()]
    ]) {
      try {
        Promise.resolve(cleanup()).catch(error => logger?.warn?.('auth.signout.conversation_cleanup.failed', {
          label, message: error?.message || String(error)
        }));
      } catch (error) {
        logger?.warn?.('auth.signout.conversation_cleanup.failed', {
          label, message: error?.message || String(error)
        });
      }
    }
  }, logger, 'conversation-navigation');
  lifecycle?.add?.(() => unsubscribeNavigationAuth?.());

  const conversationOpenService = new ConversationOpenService({
    getUser,
    getConversations,
    setConversations,
    resolveConversation: async (conversationId, userId) => {
      if (typeof win.rimResolveConversationForOpen === 'function') {
        return win.rimResolveConversationForOpen(conversationId, userId);
      }
      const result = await repository.getAccessibleConversation(conversationId, userId);
      if (!result.ok) throw result.error;
      return result.value;
    },
    beginNavigation: id => conversationNavigation.begin(id),
    isNavigationCurrent: token => conversationNavigation.isCurrent(token),
    commitSelection: (token, conversation) => conversationNavigation.commit(token, conversation),
    shell: conversationShell,
    loadMessages: async conversation => {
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
    trackOpen: async payload => {
      try { await win.rimTrackEvent?.('conversation_open', payload); } catch { /* ignore */ }
    },
    documentRef,
    windowRef: win,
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

  entrypoints?.wrap?.('openConversation', () => function (id) {
    return conversationOpen.open({ id, opener: targetId => conversationOpenService.open(targetId) });
  });

  
  const appEl = () => documentRef?.getElementById?.('app') || win.document?.getElementById?.('app');
  const previousBackToChats = win.backToChats;
  const previousBackToChatsOwned = win.__RIM_BACK_TO_CHATS_OWNED;
  win.__RIM_BACK_TO_CHATS_OWNED = true;
  const backToChats = (...a) => {
    // Back to the list is a navigation boundary: invalidate pending opens and
    // release the current timeline so reopening the same DM gets a fresh cycle.
    conversationOpen.invalidate();
    conversationNavigation.invalidate();
    try {
      const reset = win.rimResetConversationTimeline?.();
      if (reset && typeof reset.catch === 'function') {
        reset.catch(error => logger?.warn?.('chat.timeline.back.reset.failed', { message: error?.message }));
      }
    } catch (error) {
      logger?.warn?.('chat.timeline.back.reset.failed', { message: error?.message });
    }
    // A hidden conversation must not remain the active read/typing target.
    // Otherwise its incoming messages are incorrectly treated as already read
    // while the user is looking at the chat list.
    try { cancelReply?.(); } catch { /* optional composer cleanup */ }
    try { setReplyTarget?.(null); setActiveConversation?.(null); } catch (error) {
      logger?.warn?.('chat.navigation.back.clear_state.failed', { message: error?.message || String(error) });
    }
    for (const [label, cleanup] of [
      ['typing', () => typingPresence?.unbind?.()],
      ['read_receipts', () => readReceipts?.unbind?.()]
    ]) {
      try {
        const pending = cleanup();
        if (pending && typeof pending.catch === 'function') {
          pending.catch(error => logger?.warn?.('chat.navigation.back.cleanup.failed', { label, message: error?.message || String(error) }));
        }
      } catch (error) {
        logger?.warn?.('chat.navigation.back.cleanup.failed', { label, message: error?.message || String(error) });
      }
    }
    try { conversationShell?.closeMobileShell?.(); } catch { /* detached shell */ }
    // The section controller is the canonical owner of the chat/list layout.
    // Calling it also clears the "open" class, which the previous back handler
    // left behind and which could keep the chat pane mounted over the list.
    try { win.showSection?.('chats'); } catch (error) {
      logger?.warn?.('chat.navigation.back_to_list.failed', { message: error?.message || String(error) });
    }
    try { appEl()?.classList.remove('rim-chat-focus'); } catch {}
    try { documentRef?.getElementById?.('chatWindow')?.classList.remove('open', 'mobile-active'); } catch { /* detached shell */ }
    try { documentRef?.getElementById?.('sidebar')?.classList.remove('mobile-hidden'); } catch { /* detached shell */ }
    return true;
  };
  win.backToChats = backToChats;
  // After modular open, focus chat chrome.
  const previousMarkChatFocus = win.__rimMarkChatFocus;
  const markFocus = () => { try { appEl()?.classList.add('rim-chat-focus'); } catch {} };
  win.__rimMarkChatFocus = markFocus;
  lifecycle?.add?.(() => {
    const ownsBackRoute = win.backToChats === backToChats;
    if (ownsBackRoute) {
      if (previousBackToChats === undefined) delete win.backToChats;
      else win.backToChats = previousBackToChats;
      if (win.__RIM_BACK_TO_CHATS_OWNED === true) {
        if (previousBackToChatsOwned === undefined) delete win.__RIM_BACK_TO_CHATS_OWNED;
        else win.__RIM_BACK_TO_CHATS_OWNED = previousBackToChatsOwned;
      }
    }
    if (win.__rimMarkChatFocus === markFocus) {
      if (previousMarkChatFocus === undefined) delete win.__rimMarkChatFocus;
      else win.__rimMarkChatFocus = previousMarkChatFocus;
    }
  });
  logger?.info?.('composition.conversationOpenSurface.bound', {});
  return { conversationNavigation, conversationOpenService, conversationOpen };
}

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
  context,
  legacy,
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
  const unsubscribeNavigationAuth = bindAuthStateSubscription(legacy?.db, event => {
    if (!lifecycle?.disposed && event === 'SIGNED_OUT') conversationNavigation.invalidate();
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
      const active = getActiveConversation?.();
      if (conversation?.id && String(active?.id ?? '') !== String(conversation.id)) {
        throw new Error('Активная переписка изменилась до загрузки истории.');
      }
      if (typeof win.rimLoadMessagesStable !== 'function') {
        throw new Error('Модуль истории сообщений ещё не готов.');
      }
      return win.rimLoadMessagesStable(conversation?.id);
    },
    subscribeMessages: options => win.subscribeToMessages?.(options),
    markRead: async () => { await win.markConversationRead?.(); },
    cancelReply: () => win.cancelReply?.(),
    notify: message => legacy?.notify?.(message),
    renderConversationList,
    trackOpen: async payload => {
      try { await win.rimTrackEvent?.('conversation_open', payload); } catch { /* ignore */ }
    },
    documentRef,
    windowRef: win,
    logger
  });
  container?.value?.('conversationOpenService', conversationOpenService);
  win.__RIM_MODULAR_OPEN_IMPL = (id, ...args) => conversationOpenService.open(id);

  const conversationOpen = new ConversationOpenCoordinator({
    beforeOpen: async ({ sequence }) => {
      if (typeof setHeaderSequence === 'function') setHeaderSequence(sequence);
      return onBeforeOpen({ sequence });
    },
    afterOpen: async ({ id, sequence, isCurrent }) => {
      if (!isCurrent()) return;
      try {
        const app = documentRef?.getElementById?.('app') || win.document?.getElementById?.('app');
        app?.classList.add('rim-chat-focus');
        documentRef?.getElementById?.('chatWindow')?.classList.add('open', 'mobile-active');
      } catch { /* ignore */ }
      const activeAfterOpen = getActiveConversation?.();
      const chatWindow = documentRef?.getElementById?.('chatWindow');
      const isSecretConversation = activeAfterOpen?.is_secret === true || activeAfterOpen?.e2e_mode === 'required';
      chatWindow?.classList?.toggle('rim-secret-chat-open', Boolean(isSecretConversation));
      if (chatWindow?.dataset) chatWindow.dataset.rimE2E = isSecretConversation ? 'required' : 'off';
      if (activeAfterOpen) {
        conversationShell?.applyAfterSelection?.(activeAfterOpen, { isCurrent });
      }
      await readReceipts?.bind?.(activeAfterOpen?.id || null);
      if (!isCurrent()) return;
      if (activeAfterOpen) await typingPresence?.bind?.(activeAfterOpen);
      if (!isCurrent()) return;

      await afterBindings?.({ id, sequence, isCurrent, activeAfterOpen });

      const state = context?.getActiveConversation?.() || getActiveConversation?.();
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
          String((context?.getActiveConversation?.() || getActiveConversation?.())?.id) === String(state.id),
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

  win.__RIM_OPEN_CONVERSATION_OWNED = true;
  entrypoints?.wrap?.('openConversation', () => function (id) {
    const opener = win.__RIM_MODULAR_OPEN_IMPL;
    if (typeof opener !== 'function') {
      throw new Error('RIM conversation opener is not initialized.');
    }
    return conversationOpen.open({ id, opener });
  });
  lifecycle?.add?.(() => {
    win.__RIM_OPEN_CONVERSATION_OWNED = false;
    try { delete win.__RIM_MODULAR_OPEN_IMPL; } catch { win.__RIM_MODULAR_OPEN_IMPL = undefined; }
  });

  
  const appEl = () => documentRef?.getElementById?.('app') || win.document?.getElementById?.('app');
  const prevBack = win.backToChats;
  win.__RIM_BACK_TO_CHATS_OWNED = true;
  win.backToChats = (...a) => {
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
    try { appEl()?.classList.remove('rim-chat-focus'); } catch {}
    return typeof prevBack === 'function' ? prevBack(...a) : undefined;
  };
  // After modular open, focus chat chrome
  const markFocus = () => { try { appEl()?.classList.add('rim-chat-focus'); } catch {} };
  win.__rimMarkChatFocus = markFocus;
logger?.info?.('composition.conversationOpenSurface.bound', {});
  return { conversationNavigation, conversationOpenService, conversationOpen };
}

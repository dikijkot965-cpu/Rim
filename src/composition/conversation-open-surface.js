import { ConversationNavigationController } from "../application/conversation-navigation-controller.js";
import { ConversationOpenService } from "../application/conversation-open-service.js";
import { ConversationOpenCoordinator } from "../application/conversation-open-coordinator.js";
import { paintDirectPeerHeader } from "../application/paint-direct-peer-header.js";
import { bindAuthStateSubscription } from "../core/auth-state-subscription.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function bindConversationOpenSurface({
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
  afterBindings = async () => {
  },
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
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const cancelReplyHandler = cancelReply || (() => win.cancelReply?.());
  const resizeComposerHandler = resizeComposer || ((composer) => win.resizeComposer?.(composer));
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const conversationNavigation = new ConversationNavigationController({
    getActiveConversation,
    setActiveConversation,
    setReplyTarget,
    onCommit: (conversation, previousConversation) => {
      cancelReplyHandler();
      if (String(previousConversation?.id || "") === String(conversation?.id || "")) return;
      const composer = documentRef?.getElementById?.("messageInput");
      if (!composer) return;
      const ownerId = String(getUser?.()?.id || "");
      const storage = draftStorage || win.localStorage || globalThis.localStorage;
      const keyFor = (conversationId) => ownerId && conversationId ? "rim.chat.draft.v1:" + encodeURIComponent(ownerId) + ":" + encodeURIComponent(String(conversationId)) : null;
      const previousKey = keyFor(previousConversation?.id);
      if (previousKey) {
        try {
          const previousDraft = String(composer.value || "");
          if (previousDraft.trim()) storage?.setItem(previousKey, previousDraft);
          else storage?.removeItem(previousKey);
        } catch (error) {
          logger?.warn?.("chat.draft.persist.failed", { conversationId: previousConversation?.id, message: error?.message || String(error) });
        }
      }
      const nextKey = keyFor(conversation?.id);
      try {
        composer.value = nextKey ? String(storage?.getItem(nextKey) || "") : "";
      } catch (error) {
        composer.value = "";
        logger?.warn?.("chat.draft.restore.failed", { conversationId: conversation?.id, message: error?.message || String(error) });
      }
      composer.style.height = "42px";
      resizeComposerHandler(composer);
    },
    logger
  });
  container?.value?.("conversationNavigation", conversationNavigation);
  bindGlobal("rimBeginConversationNavigation", (id) => conversationNavigation.begin(id));
  bindGlobal("rimIsConversationNavigationCurrent", (token) => conversationNavigation.isCurrent(token));
  bindGlobal("rimCommitConversationSelection", (token, conversation) => conversationNavigation.commit(token, conversation));
  lifecycle?.add?.(() => conversationNavigation.dispose());
  const unsubscribeNavigationAuth = bindAuthStateSubscription(client, (event) => {
    if (lifecycle?.disposed || event !== "SIGNED_OUT") return;
    conversationNavigation.invalidate();
    for (const [label, cleanup] of [
      ["typing", () => typingPresence?.unbind?.()],
      ["read_receipts", () => readReceipts?.unbind?.()]
    ]) {
      try {
        Promise.resolve(cleanup()).catch((error) => logger?.warn?.("auth.signout.conversation_cleanup.failed", {
          label,
          message: error?.message || String(error)
        }));
      } catch (error) {
        logger?.warn?.("auth.signout.conversation_cleanup.failed", {
          label,
          message: error?.message || String(error)
        });
      }
    }
  }, logger, "conversation-navigation");
  lifecycle?.add?.(() => unsubscribeNavigationAuth?.());
  const conversationOpenService = new ConversationOpenService({
    getUser,
    getConversations,
    setConversations,
    resolveConversation: async (conversationId, userId) => {
      if (typeof win.rimResolveConversationForOpen === "function") {
        return win.rimResolveConversationForOpen(conversationId, userId);
      }
      const result = await repository.getAccessibleConversation(conversationId, userId);
      if (!result.ok) throw result.error;
      return result.value;
    },
    beginNavigation: (id) => conversationNavigation.begin(id),
    isNavigationCurrent: (token) => conversationNavigation.isCurrent(token),
    commitSelection: (token, conversation) => conversationNavigation.commit(token, conversation),
    shell: conversationShell,
    loadMessages: async (conversation) => {
      const active = getActiveConversation();
      if (conversation?.id && String(active?.id ?? "") !== String(conversation.id)) {
        throw new Error("\u0410\u043A\u0442\u0438\u0432\u043D\u0430\u044F \u043F\u0435\u0440\u0435\u043F\u0438\u0441\u043A\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0430\u0441\u044C \u0434\u043E \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438 \u0438\u0441\u0442\u043E\u0440\u0438\u0438.");
      }
      if (typeof loadMessages !== "function") {
        throw new Error("\u041C\u043E\u0434\u0443\u043B\u044C \u0438\u0441\u0442\u043E\u0440\u0438\u0438 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0439 \u043D\u0435 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0451\u043D.");
      }
      return loadMessages(conversation?.id);
    },
    subscribeMessages,
    markRead,
    cancelReply,
    notify,
    renderConversationList,
    trackOpen: async (payload) => {
      try {
        await win.rimTrackEvent?.("conversation_open", payload);
      } catch {
      }
    },
    documentRef,
    logger
  });
  container?.value?.("conversationOpenService", conversationOpenService);
  const conversationOpen = new ConversationOpenCoordinator({
    beforeOpen: async ({ sequence }) => {
      if (typeof setHeaderSequence === "function") setHeaderSequence(sequence);
      return onBeforeOpen({ sequence });
    },
    afterOpen: async ({ id, sequence, isCurrent }) => {
      if (!isCurrent()) return;
      const activeAfterOpen = getActiveConversation?.();
      const chatWindow = documentRef?.getElementById?.("chatWindow");
      const isSecretConversation = activeAfterOpen?.is_secret === true || activeAfterOpen?.e2e_mode === "required";
      chatWindow?.classList?.toggle("rim-secret-chat-open", Boolean(isSecretConversation));
      if (chatWindow?.dataset) chatWindow.dataset.rimE2E = isSecretConversation ? "required" : "off";
      await readReceipts?.bind?.(activeAfterOpen?.id || null);
      if (!isCurrent()) return;
      if (activeAfterOpen) await typingPresence?.bind?.(activeAfterOpen);
      if (!isCurrent()) return;
      await afterBindings?.({ id, sequence, isCurrent, activeAfterOpen });
      const state = getActiveConversation();
      if (state) events?.emit?.("conversation.opened", { conversation: state });
      if (state?.type !== "direct") return;
      const resolved = await paintDirectPeerHeader({
        conversation: state,
        user: getUser?.(),
        repository,
        resolveChatHeader,
        applyPeerAvatar,
        documentRef,
        windowRef: win,
        isCurrent: () => isCurrent() && String(getActiveConversation()?.id) === String(state.id),
        sequence,
        logger
      });
      if (resolved && isCurrent()) {
        events?.emit?.("chat.opened", { conversation: state, peer: resolved.peer });
      }
    },
    logger
  });
  container?.value?.("conversationOpen", conversationOpen);
  lifecycle?.add?.(() => conversationOpen.dispose());
  entrypoints?.wrap?.("openConversation", () => function(id) {
    return conversationOpen.open({ id, opener: (targetId) => conversationOpenService.open(targetId) });
  });
  const appEl = () => documentRef?.getElementById?.("app") || win.document?.getElementById?.("app");
  const previousBackToChatsOwned = win.__RIM_BACK_TO_CHATS_OWNED;
  win.__RIM_BACK_TO_CHATS_OWNED = true;
  const backToChats = (...a) => {
    conversationOpen.invalidate();
    conversationNavigation.invalidate();
    try {
      const reset = win.rimResetConversationTimeline?.();
      if (reset && typeof reset.catch === "function") {
        reset.catch((error) => logger?.warn?.("chat.timeline.back.reset.failed", { message: error?.message }));
      }
    } catch (error) {
      logger?.warn?.("chat.timeline.back.reset.failed", { message: error?.message });
    }
    try {
      cancelReply?.();
    } catch {
    }
    try {
      setReplyTarget?.(null);
      setActiveConversation?.(null);
    } catch (error) {
      logger?.warn?.("chat.navigation.back.clear_state.failed", { message: error?.message || String(error) });
    }
    for (const [label, cleanup] of [
      ["typing", () => typingPresence?.unbind?.()],
      ["read_receipts", () => readReceipts?.unbind?.()]
    ]) {
      try {
        const pending = cleanup();
        if (pending && typeof pending.catch === "function") {
          pending.catch((error) => logger?.warn?.("chat.navigation.back.cleanup.failed", { label, message: error?.message || String(error) }));
        }
      } catch (error) {
        logger?.warn?.("chat.navigation.back.cleanup.failed", { label, message: error?.message || String(error) });
      }
    }
    try {
      conversationShell?.closeMobileShell?.();
    } catch {
    }
    try {
      win.showSection?.("chats");
    } catch (error) {
      logger?.warn?.("chat.navigation.back_to_list.failed", { message: error?.message || String(error) });
    }
    try {
      appEl()?.classList.remove("rim-chat-focus");
    } catch {
    }
    try {
      documentRef?.getElementById?.("chatWindow")?.classList.remove("open", "mobile-active");
    } catch {
    }
    try {
      documentRef?.getElementById?.("sidebar")?.classList.remove("mobile-hidden");
    } catch {
    }
    return true;
  };
  bindGlobal("backToChats", backToChats);
  const markFocus = () => {
    try {
      appEl()?.classList.add("rim-chat-focus");
    } catch {
    }
  };
  bindGlobal("__rimMarkChatFocus", markFocus);
  lifecycle?.add?.(() => {
    if (win.backToChats === backToChats) {
      if (previousBackToChatsOwned === void 0) delete win.__RIM_BACK_TO_CHATS_OWNED;
      else win.__RIM_BACK_TO_CHATS_OWNED = previousBackToChatsOwned;
    }
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.conversationOpenSurface.bound", {});
  return { conversationNavigation, conversationOpenService, conversationOpen };
}
export {
  bindConversationOpenSurface
};

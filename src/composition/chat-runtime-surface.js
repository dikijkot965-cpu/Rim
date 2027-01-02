import { ReadReceiptController } from "../application/read-receipt-controller.js";
import { MessageDecorationsController } from "../application/message-decorations-controller.js";
import { MessageListRenderer } from "../application/message-list-renderer.js";
import { TypingPresenceController } from "../application/typing-presence-controller.js";
import { OwnPresenceController } from "../application/own-presence-controller.js";
import { bindAuthStateSubscription } from "../core/auth-state-subscription.js";
import { VoiceMessageController } from "../application/voice-message-controller.js";
import { PinnedMessagesController } from "../application/pinned-messages-controller.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function bindChatRuntimeSurface({
  client,
  e2eScopeRepository = null,
  e2eRuntime = null,
  e2eEncryptedMediaStorageEnabled = false,
  getUser,
  getActiveConversation,
  getMessages,
  notify,
  logger,
  container,
  lifecycle,
  pinnedMessages: sharedPinnedMessages = null,
  documentRef = globalThis.document,
  windowRef = globalThis.window
}) {
  const win = windowRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const readReceipts = new ReadReceiptController({
    client,
    getUser,
    getActiveConversation,
    getMessages,
    getPreferences: () => {
      try {
        return JSON.parse(localStorage.getItem("rim_privacy_preferences_v1") || "{}");
      } catch {
        return {};
      }
    },
    logger
  });
  container?.value?.("readReceipts", readReceipts);
  bindGlobal("__RIM_READ_RECEIPTS_OWNED", true);
  const messageDecorations = new MessageDecorationsController({
    client,
    getUser,
    getMessages,
    logger
  });
  container?.value?.("messageDecorations", messageDecorations);
  bindGlobal("__RIM_MESSAGE_DECORATIONS_OWNED", true);
  const messageListRenderer = new MessageListRenderer({
    getOutboxMessages: () => {
      try {
        const convId = getActiveConversation?.()?.id;
        const userId = getUser?.()?.id;
        let outbox = null;
        try {
          if (container?.has?.("messageOutbox")) outbox = container.get?.("messageOutbox");
        } catch {
        }
        outbox = outbox || win.__rimMessageOutbox || null;
        if (!outbox || !convId) return [];
        return outbox.toLocalMessages?.(convId, userId) || [];
      } catch {
        return [];
      }
    },
    client,
    getUser,
    getActiveConversation,
    getMessages,
    logger
  });
  container?.value?.("messageListRenderer", messageListRenderer);
  const pinnedMessages = sharedPinnedMessages || new PinnedMessagesController({
    client,
    getUser,
    getActiveConversation,
    notify,
    windowRef: win,
    documentRef,
    logger
  });
  if (!sharedPinnedMessages) {
    container?.value?.("pinnedMessages", pinnedMessages);
    lifecycle?.add?.(() => pinnedMessages.dispose?.());
  }
  const openPinnedMessages = () => pinnedMessages.open();
  const refreshPinnedMessageBanner = () => pinnedMessages.renderCompactBanner();
  bindGlobal("openPinnedMessages", openPinnedMessages);
  bindGlobal("refreshPinnedMessageBanner", refreshPinnedMessageBanner);
  bindGlobal("__rimMessageListRenderer", messageListRenderer);
  const voiceMessages = new VoiceMessageController({
    client,
    e2eScopeRepository,
    e2eRuntime,
    e2eEncryptedMediaStorageEnabled,
    getUser,
    getActiveConversation,
    notify,
    reloadMessages: async () => {
      await win.loadMessages?.();
    },
    moveChatToTop: (id, createdAt, preview) => {
      try {
        win.moveChatToTop?.(id, createdAt, preview);
      } catch {
      }
    },
    logger
  });
  container?.value?.("voiceMessages", voiceMessages);
  bindGlobal("__RIM_VOICE_OWNED", true);
  const startVoiceMessage = () => voiceMessages.toggleRecording();
  bindGlobal("rimStartVoiceMessage", startVoiceMessage);
  voiceMessages.ensureButton();
  lifecycle?.add?.(() => voiceMessages.dispose());
  let voiceRefreshTimer = null;
  let voiceDisposed = false;
  const unsubscribeVoiceAuth = bindAuthStateSubscription(client, (event) => {
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
      if (voiceRefreshTimer) clearTimeout(voiceRefreshTimer);
      voiceRefreshTimer = setTimeout(() => {
        voiceRefreshTimer = null;
        if (!voiceDisposed) voiceMessages.ensureButton();
      }, 0);
    }
  }, logger, "voice");
  lifecycle?.add?.(() => {
    voiceDisposed = true;
    if (voiceRefreshTimer) {
      clearTimeout(voiceRefreshTimer);
      voiceRefreshTimer = null;
    }
    unsubscribeVoiceAuth?.();
  });
  const typingPresence = new TypingPresenceController({
    client,
    connectionStatus: container?.get?.("connectionStatus") || null,
    getUser,
    getActiveConversation,
    logger
  });
  container?.value?.("typingPresence", typingPresence);
  bindGlobal("__RIM_TYPING_PRESENCE_OWNED", true);
  typingPresence.bindInput();
  lifecycle?.add?.(() => typingPresence.dispose());
  const ownPresence = new OwnPresenceController({
    client,
    getUser,
    logger
  });
  container?.value?.("ownPresence", ownPresence);
  bindGlobal("__RIM_OWN_PRESENCE_OWNED", true);
  ownPresence.start();
  lifecycle?.add?.(() => ownPresence.dispose());
  const unsubscribeOwnPresenceAuth = bindAuthStateSubscription(client, (event) => {
    if (event === "SIGNED_OUT") ownPresence.stop();
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") ownPresence.start();
  }, logger, "own-presence");
  lifecycle?.add?.(() => unsubscribeOwnPresenceAuth?.());
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.chatRuntimeSurface.bound", {});
  return {
    readReceipts,
    messageDecorations,
    messageListRenderer,
    voiceMessages,
    typingPresence,
    ownPresence
  };
}
export {
  bindChatRuntimeSurface
};

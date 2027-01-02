import {
  ChatInfoController
} from "../application/chat-info-controller.js";
import {
  PinnedMessagesController
} from "../application/pinned-messages-controller.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function resultErrorMessage(error) {
  if (error && typeof error === "object" && "message" in error) {
    const message = error.message;
    return message ? String(message) : null;
  }
  return null;
}
function bindChatAudience({
  client,
  getUser,
  notify = () => {
  },
  getActiveConversation = null,
  getConversationList = () => null,
  getProfiles = null,
  conversationTitle = null,
  showModal = null,
  logger = null,
  container = null,
  lifecycle = null,
  windowRef = globalThis.window
}) {
  const win = windowRef;
  const readActiveConversation = getActiveConversation || (() => win.activeConversation || null);
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const chatInfo = new ChatInfoController({
    client,
    getUser,
    getActiveConversation: readActiveConversation,
    getConversationList,
    getProfiles,
    conversationTitle,
    showModal,
    notify,
    logger,
    windowRef: win
  });
  container?.value?.("chatInfo", chatInfo);
  let pinnedMessages = null;
  const mutatePin = async (action, messageId) => {
    const user = getUser?.();
    const conversation = readActiveConversation();
    if (!user?.id || !conversation?.id || typeof messageId !== "string" && typeof messageId !== "number" || !String(messageId)) {
      const message = action === "pin" ? "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: \u0447\u0430\u0442 \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D." : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0431\u0440\u0430\u0442\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: \u0447\u0430\u0442 \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D.";
      notify?.(message);
      return { ok: false };
    }
    const userId = String(user.id);
    const conversationId = String(conversation.id);
    const normalizedMessageId = String(messageId);
    const query = client.from("message_pins");
    const { error } = action === "pin" ? await query.upsert({
      user_id: userId,
      conversation_id: conversationId,
      message_id: normalizedMessageId
    }, { onConflict: "user_id,message_id" }) : await query.delete().eq("user_id", userId).eq("conversation_id", conversationId).eq("message_id", normalizedMessageId);
    if (error) {
      logger?.warn?.(action === "pin" ? "message.pin.failed" : "message.unpin.failed", {
        message: error.message,
        conversationId,
        messageId: normalizedMessageId
      });
      notify?.(action === "pin" ? "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435." : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0443\u0431\u0440\u0430\u0442\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
      return { ok: false, error };
    }
    await pinnedMessages?.renderCompactBanner({ force: true });
    notify?.(action === "pin" ? "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0435." : "\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0443\u0431\u0440\u0430\u043D\u043E \u0438\u0437 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0445.");
    return { ok: true };
  };
  pinnedMessages = new PinnedMessagesController({
    client,
    getUser,
    getActiveConversation: readActiveConversation,
    notify,
    featureError: (message, error) => {
      if (typeof win.featureError === "function") win.featureError(message, error);
      else notify?.(message);
    },
    logger,
    unpinMessage: (messageId) => mutatePin("unpin", messageId),
    windowRef: win
  });
  container?.value?.("pinnedMessages", pinnedMessages);
  bindGlobal("openChatInfo", async () => {
    const result = await chatInfo.open();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal("addGroupMember", async () => {
    const result = await chatInfo.addGroupMember();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal("__RIM_PINNED_MESSAGES_OWNED", true);
  bindGlobal("openPinnedMessages", async () => {
    const result = await pinnedMessages?.open();
    if (result && !result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  });
  bindGlobal("pinMessage", (messageId) => mutatePin("pin", messageId));
  bindGlobal("unpinMessage", (messageId) => mutatePin("unpin", messageId));
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
    chatInfo.dispose?.();
    pinnedMessages?.dispose?.();
  });
  logger?.info?.("composition.chatAudience.bound", {});
  return { chatInfo, pinnedMessages };
}
export {
  bindChatAudience
};

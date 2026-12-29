import { ChatInfoController } from "../application/chat-info-controller.js";
import { PinnedMessagesController } from "../application/pinned-messages-controller.js";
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
  getActiveConversation = () => null,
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
  const getChatInfoUser = () => {
    const user = getUser?.();
    return user?.id === void 0 || user.id === null ? null : { id: String(user.id) };
  };
  const getChatInfoConversation = () => getActiveConversation?.() || null;
  const chatInfo = new ChatInfoController({
    client,
    getUser: getChatInfoUser,
    getActiveConversation: getChatInfoConversation,
    getConversationList,
    getProfiles,
    conversationTitle,
    showModal,
    notify,
    logger,
    windowRef: win
  });
  container?.value?.("chatInfo", chatInfo);
  lifecycle?.add?.(() => chatInfo.dispose?.());
  win.openChatInfo = async () => {
    const result = await chatInfo.open();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  };
  win.addGroupMember = async () => {
    const result = await chatInfo.addGroupMember();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  };
  const pinnedMessages = new PinnedMessagesController({
    client,
    getUser,
    getActiveConversation: () => win.activeConversation || null,
    notify,
    featureError: (message, error) => {
      if (typeof win.featureError === "function") win.featureError(message, error);
      else notify?.(message);
    },
    logger,
    windowRef: win
  });
  container?.value?.("pinnedMessages", pinnedMessages);
  win.__RIM_PINNED_MESSAGES_OWNED = true;
  win.openPinnedMessages = async () => {
    const result = await pinnedMessages.open();
    if (!result.ok) {
      const message = resultErrorMessage(result.error);
      if (message) notify?.(message);
    }
    return result;
  };
  win.pinMessage = async (messageId) => {
    const user = getUser?.();
    const conversation = win.activeConversation || null;
    if (!user?.id || !conversation?.id || !messageId) {
      notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435: \u0447\u0430\u0442 \u0438\u043B\u0438 \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C \u043D\u0435 \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0451\u043D.");
      return { ok: false };
    }
    const { error } = await client.from("message_pins").upsert({
      user_id: String(user.id),
      conversation_id: String(conversation.id),
      message_id: String(messageId)
    }, { onConflict: "user_id,message_id" });
    if (error) {
      logger?.warn?.("message.pin.failed", { message: error.message });
      notify?.("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u043A\u0440\u0435\u043F\u0438\u0442\u044C \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435.");
      return { ok: false, error };
    }
    notify?.("\u0421\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0434\u043E\u0431\u0430\u0432\u043B\u0435\u043D\u043E \u0432 \u0437\u0430\u043A\u0440\u0435\u043F\u043B\u0451\u043D\u043D\u044B\u0435.");
    return { ok: true };
  };
  lifecycle?.add?.(() => {
    win.__RIM_PINNED_MESSAGES_OWNED = false;
    pinnedMessages.dispose?.();
  });
  logger?.info?.("composition.chatAudience.bound", {});
  return { chatInfo, pinnedMessages };
}
export {
  bindChatAudience
};

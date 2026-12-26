import { displayConversationTitle, isDirectConversation } from "../domain/conversation.js";
function errorMessage(error) {
  if (typeof error === "object" && error !== null && "message" in error) {
    return String(error.message || "Unknown error");
  }
  return error instanceof Error ? error.message : String(error);
}
async function resolveChatHeader({
  conversation,
  user,
  repository,
  logger
}) {
  if (!isDirectConversation(conversation)) {
    return { title: displayConversationTitle(conversation, null), peer: null };
  }
  let peer = conversation.other_profile || conversation.peer_profile || conversation.other_user || null;
  try {
    if (peer?.id != null && typeof repository?.getPeerPresence === "function") {
      const presence = await repository.getPeerPresence(peer.id);
      if (presence.ok && presence.value) peer = { ...peer, ...presence.value };
      else if (!presence.ok) {
        logger?.warn?.("chat.peer.presence.failed", {
          conversationId: conversation.id,
          message: presence.error?.message
        });
      }
    } else if (typeof repository?.getDirectPeer === "function") {
      const result = await repository.getDirectPeer(conversation.id, user?.id);
      if (result.ok && result.value) peer = result.value;
      else if (!result.ok) {
        logger?.warn?.("chat.peer.resolve.failed", {
          conversationId: conversation.id,
          message: result.error?.message
        });
      }
    }
  } catch (error) {
    logger?.warn?.("chat.peer.resolve.exception", {
      conversationId: conversation.id,
      message: errorMessage(error)
    });
  }
  return { title: displayConversationTitle(conversation, peer), peer };
}
export {
  resolveChatHeader
};

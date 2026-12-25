const isDirectConversation = (conversation) => conversation?.type === "direct";
const isGroupConversation = (conversation) => conversation?.type === "group";
const displayConversationTitle = (conversation, peer) => {
  if (isDirectConversation(conversation)) {
    return peer?.display_name?.trim() || peer?.username?.trim() || conversation?.title?.trim() || conversation?.other_profile?.display_name?.trim() || conversation?.peer_profile?.display_name?.trim() || "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
  }
  return conversation?.title?.trim() || "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430";
};
function conversationActivityTime(conversation) {
  const raw = conversation?._rimLastMessageAt || conversation?.last_message_at || conversation?.updated_at || conversation?.created_at;
  const value = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(value) ? value : 0;
}
function compareConversationsByActivity(a, b) {
  const delta = conversationActivityTime(b) - conversationActivityTime(a);
  if (delta) return delta;
  return String(b?.id ?? "").localeCompare(String(a?.id ?? ""));
}
function sortConversationsByActivity(list) {
  return [...list || []].sort(compareConversationsByActivity);
}
function filterConversations(list, query, peerTitleById = {}) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return list || [];
  return (list || []).filter((chat) => {
    const title = String(
      chat?.title || peerTitleById[String(chat?.id)] || chat?.other_profile?.display_name || chat?.peer_profile?.display_name || ""
    ).toLowerCase();
    const type = String(chat?.type || "").toLowerCase();
    const preview = String(chat?._rimLastMessagePreview || "").toLowerCase();
    return title.includes(q) || type.includes(q) || preview.includes(q);
  });
}
function conversationSubtitle(conversation) {
  if (conversation?._rimLastMessagePreview) return String(conversation._rimLastMessagePreview).slice(0, 100);
  if (isDirectConversation(conversation)) return "\u041B\u0438\u0447\u043D\u044B\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u044F";
  if (isGroupConversation(conversation)) return "\u0413\u0440\u0443\u043F\u043F\u043E\u0432\u0430\u044F \u0431\u0435\u0441\u0435\u0434\u0430";
  if (conversation?.type === "channel") return conversation?.username ? "@" + conversation.username : "\u041A\u0430\u043D\u0430\u043B";
  return "";
}
function messagePreview(message) {
  const body = String(message?.body || "").replace(/\s+/g, " ").trim();
  if (body) return body.slice(0, 100);
  if (message?.image_path) return "\u0424\u043E\u0442\u043E";
  if (message?.attachment_path) {
    return message.attachment_name ? `\u0424\u0430\u0439\u043B: ${message.attachment_name}` : "\u0412\u043B\u043E\u0436\u0435\u043D\u0438\u0435";
  }
  if (message?.sticker_id) return "\u0421\u0442\u0438\u043A\u0435\u0440";
  return "\u041D\u043E\u0432\u043E\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435";
}
export {
  compareConversationsByActivity,
  conversationActivityTime,
  conversationSubtitle,
  displayConversationTitle,
  filterConversations,
  isDirectConversation,
  isGroupConversation,
  messagePreview,
  sortConversationsByActivity
};

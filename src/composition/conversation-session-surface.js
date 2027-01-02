import { ProfileRepository } from "../infrastructure/supabase/profile-repository.js";
import { ConversationListController } from "../application/conversation-list-controller.js";
import { ConversationStateController } from "../application/conversation-state-controller.js";
import { ConversationShellController } from "../application/conversation-shell-controller.js";
import { ProfileRealtimeController } from "../application/profile-realtime-controller.js";
import { bindAuthStateSubscription } from "../core/auth-state-subscription.js";
import { bindOwnedGlobal } from "../core/global-lease.js";
function bindConversationSessionSurface({
  repository,
  client,
  getConversations,
  setConversations,
  getUser,
  getActiveConversation,
  getMessages,
  e2eMessageStore = null,
  avatarUrlFor,
  notify,
  logger,
  container,
  lifecycle,
  events = null,
  applyPeerAvatar = null,
  getHeaderSequence = () => 0,
  documentRef = globalThis.document,
  windowRef = globalThis.window
}) {
  const win = windowRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };
  const getPrivacyPreferences = () => {
    try {
      return JSON.parse(win.localStorage?.getItem?.("rim_privacy_preferences_v1") || "{}");
    } catch {
      return {};
    }
  };
  const conversationList = new ConversationListController({
    repository,
    getConversations,
    setConversations,
    getUser,
    getPreferences: getPrivacyPreferences,
    getActiveConversation,
    avatarUrlFor,
    logger,
    notify
  });
  container?.value?.("conversationList", conversationList);
  const renderConversationList = () => conversationList.paintList();
  bindGlobal('renderConversationList', renderConversationList);
  let profileRepository = null;
  if (client) {
    profileRepository = new ProfileRepository(client);
    try {
      if (container && !container.has?.("profileRepository")) {
        container.value?.("profileRepository", profileRepository);
      }
    } catch {
    }
  } else if (container?.has?.("profileRepository")) {
    try {
      profileRepository = container.get?.("profileRepository");
    } catch {
    }
  }
  const getProfiles = async (ids) => {
    if (!profileRepository) return {};
    const result = await profileRepository.getByIds(ids);
    return result.ok ? result.value : {};
  };
  bindGlobal('getProfiles', getProfiles);
  bindGlobal('__RIM_FAVORITES_ROW_OWNED', true);
  lifecycle?.add?.(() => conversationList.invalidate?.());
  const conversationState = new ConversationStateController({
    repository,
    client,
    getConversations,
    getUser,
    getPreferences: getPrivacyPreferences,
    getE2EMessageStore: () => e2eMessageStore,
    getActiveConversation,
    getMessages,
    renderList: () => win.renderConversationList?.(),
    logger
  });
  container?.value?.("conversationState", conversationState);
  const unsubscribeE2EPreviewEvents = ["received", "sent"].map(
    (eventName) => events?.on?.(eventName, (message) => conversationState.noteE2EMessage(message))
  ).filter((unsubscribe) => typeof unsubscribe === "function");
  lifecycle?.add?.(() => unsubscribeE2EPreviewEvents.forEach((unsubscribe) => unsubscribe?.()));
  conversationList.hydrateActivity = (ids, options) => conversationState.hydrateActivity(ids, options);
  lifecycle?.add?.(() => conversationState.stopRealtime?.());
  const conversationShell = new ConversationShellController({
    client,
    logger
  });
  container?.value?.("conversationShell", conversationShell);
  bindGlobal('__RIM_CONVERSATION_SHELL_OWNED', true);
  bindGlobal('rimApplyConversationShell', (conversation, options) => conversationShell.applyAfterSelection(conversation, options));
  lifecycle?.add?.(() => conversationShell.dispose?.());
  const profileRealtimeShell = conversationShell;
  const profileRealtime = new ProfileRealtimeController({
    client,
    getUser,
    getConversations,
    getActiveConversation,
    getMessages,
    conversationList,
    conversationShell: profileRealtimeShell,
    avatarUrlFor,
    applyPeerAvatar,
    getHeaderSequence,
    documentRef,
    windowRef: win,
    logger
  });
  container?.value?.("profileRealtime", profileRealtime);
  profileRealtime.start();
  conversationList.onPeersResolved = () => profileRealtime.sync();
  const unsubscribeProfileConversation = events?.on?.("conversation.opened", () => profileRealtime.sync());
  const unsubscribeProfileAuth = bindAuthStateSubscription(client, (event) => {
    if (event === "SIGNED_OUT") void profileRealtime.removeAllChannels();
    else if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") void profileRealtime.sync();
  }, logger, "profile-realtime");
  lifecycle?.add?.(() => unsubscribeProfileConversation?.());
  lifecycle?.add?.(() => unsubscribeProfileAuth?.());
  lifecycle?.add?.(() => profileRealtime.dispose());
  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.("composition.conversationSessionSurface.bound", {});
  return { conversationList, conversationState, conversationShell, profileRealtime };
}
export {
  bindConversationSessionSurface
};

import { ProfileRepository, type ProfileRepositoryClient } from '../infrastructure/supabase/profile-repository.ts';
import { ConversationListController, type ConversationListControllerOptions } from '../application/conversation-list-controller.ts';
import { ConversationStateController, type ConversationStateControllerOptions } from '../application/conversation-state-controller.ts';
import { ConversationShellController } from '../application/conversation-shell-controller.ts';
import { ProfileRealtimeController, type ProfileRealtimeControllerOptions } from '../application/profile-realtime-controller.ts';
import { bindAuthStateSubscription, type AuthStateClient, type AuthStateLogger } from '../core/auth-state-subscription.ts';

export interface ConversationSessionWindow extends Window {
  renderConversationList?: () => void;
  getProfiles?: (ids: Array<string | number>) => Promise<Record<string, unknown>>;
  __RIM_FAVORITES_ROW_OWNED?: boolean;
  __RIM_CONVERSATION_SHELL_OWNED?: boolean;
  rimApplyConversationShell?: (conversation: any, options?: any) => any;
  currentChannel?: unknown;
}
export interface ConversationSessionContainer {
  value?(key: string, value: unknown): unknown;
  has?(key: string): boolean;
  get?(key: string): unknown;
}
export interface ConversationSessionLifecycle { add?(cleanup: () => unknown): unknown; }
export interface ConversationSessionEvents {
  on?(event: string, handler: (payload?: any) => unknown): (() => unknown) | void;
}
export interface ConversationSessionLogger {
  info?(event: string, context?: Record<string, unknown>): void;
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface ConversationSessionSurfaceDependencies {
  repository: ConversationListControllerOptions['repository'] & ConversationStateControllerOptions['repository'];
  client?: ProfileRepositoryClient & AuthStateClient & { from<T = unknown>(table: string): any; channel(name: string): any; removeChannel?(channel: any): Promise<unknown> } | null;
  getConversations: () => any[];
  setConversations?: (rows: any[]) => void;
  getUser: () => { id?: string | number | null } | null;
  getActiveConversation: () => any;
  getMessages: () => any[];
  e2eMessageStore?: ReturnType<NonNullable<ConversationStateControllerOptions['getE2EMessageStore']>>;
  avatarUrlFor: (peer: any) => Promise<string | null>;
  notify?: (message: string) => void;
  logger?: ConversationSessionLogger | null;
  container?: ConversationSessionContainer | null;
  lifecycle?: ConversationSessionLifecycle | null;
  events?: ConversationSessionEvents | null;
  applyPeerAvatar?: NonNullable<ProfileRealtimeControllerOptions['applyPeerAvatar']>;
  getHeaderSequence?: () => number;
  documentRef?: Document;
  windowRef?: ConversationSessionWindow;
}

/**
 * Composition: conversation list, state projection, and chat shell chrome.
 * The root owns registration and disposal; application controllers own behavior.
 */
export function bindConversationSessionSurface({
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
}: ConversationSessionSurfaceDependencies): {
  conversationList: ConversationListController;
  conversationState: ConversationStateController;
  conversationShell: ConversationShellController;
  profileRealtime: ProfileRealtimeController;
} {
  const win = windowRef;

  const getPrivacyPreferences = () => {
    try { return JSON.parse(win.localStorage?.getItem?.('rim_privacy_preferences_v1') || '{}'); }
    catch { return {}; }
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
  container?.value?.('conversationList', conversationList);
  const renderConversationList = () => conversationList.paintList();
  win.renderConversationList = renderConversationList;
  lifecycle?.add?.(() => {
    if (win.renderConversationList === renderConversationList) {
      try { delete win.renderConversationList; } catch { win.renderConversationList = null; }
    }
  });
  let profileRepository = null;
  if (client) {
    profileRepository = new ProfileRepository(client);
    try {
      if (container && !container.has?.('profileRepository')) {
        container.value?.('profileRepository', profileRepository);
      }
    } catch { /* ignore */ }
  } else if (container?.has?.('profileRepository')) {
    try { profileRepository = container.get('profileRepository') as ProfileRepository; } catch { /* ignore */ }
  }
  win.getProfiles = async (ids) => {
    if (!profileRepository) return {};
    const result = await profileRepository.getByIds(ids);
    return result.ok ? result.value : {};
  };
  win.__RIM_FAVORITES_ROW_OWNED = true;
  lifecycle?.add?.(() => {
    win.__RIM_FAVORITES_ROW_OWNED = false;
    conversationList.invalidate?.();
  });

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
  container?.value?.('conversationState', conversationState);
  const unsubscribeE2EPreviewEvents = ['received', 'sent'].map(eventName =>
    events?.on?.(eventName, message => conversationState.noteE2EMessage(message))
  ).filter((unsubscribe): unsubscribe is () => unknown => typeof unsubscribe === 'function');
  lifecycle?.add?.(() => unsubscribeE2EPreviewEvents.forEach(unsubscribe => unsubscribe?.()));
  // Startup list load waits for this projection before painting, so the first
  // visible order already reflects last-message activity.
  conversationList.hydrateActivity = (ids, options) => conversationState.hydrateActivity(ids, options);
  lifecycle?.add?.(() => conversationState.stopRealtime?.());

  const conversationShell = new ConversationShellController({
    client,
    logger
  });
  container?.value?.('conversationShell', conversationShell);
  win.__RIM_CONVERSATION_SHELL_OWNED = true;
  win.rimApplyConversationShell = (conversation, options) =>
    conversationShell.applyAfterSelection(conversation, options);
  lifecycle?.add?.(() => {
    win.__RIM_CONVERSATION_SHELL_OWNED = false;
    conversationShell.dispose?.();
  });

  const profileRealtime = new ProfileRealtimeController({
    client, getUser, getConversations, getActiveConversation, getMessages, conversationList,
    conversationShell, avatarUrlFor, applyPeerAvatar, getHeaderSequence,
    documentRef, windowRef: win, logger
  });
  container?.value?.('profileRealtime', profileRealtime);
  profileRealtime.start();
  conversationList.onPeersResolved = () => profileRealtime.sync();
  const unsubscribeProfileConversation = events?.on?.('conversation.opened', () => profileRealtime.sync());
  const unsubscribeProfileAuth = bindAuthStateSubscription(client, event => {
    if (event === 'SIGNED_OUT') void profileRealtime.removeAllChannels();
    else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') void profileRealtime.sync();
  }, logger, 'profile-realtime');
  lifecycle?.add?.(() => unsubscribeProfileConversation?.());
  lifecycle?.add?.(() => unsubscribeProfileAuth?.());
  lifecycle?.add?.(() => profileRealtime.dispose());

  logger?.info?.('composition.conversationSessionSurface.bound', {});
  return { conversationList, conversationState, conversationShell, profileRealtime };
}
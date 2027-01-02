import { ProfileRepository, type ProfileRepositoryClient } from '../infrastructure/supabase/profile-repository.ts';
import { ConversationListController, type ConversationListControllerOptions, type ConversationListRecord, type ConversationListAvatarSource } from '../application/conversation-list-controller.ts';
import { ConversationStateController, type ConversationStateControllerOptions, type ConversationStateRecord, type ConversationStateMessage, type ConversationStateE2EMessage } from '../application/conversation-state-controller.ts';
import { ConversationShellController, type ConversationShellOptions, type ShellConversation, type ApplyAfterSelectionOptions } from '../application/conversation-shell-controller.ts';
import { ProfileRealtimeController } from '../application/profile-realtime-controller.ts';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.ts';
import { bindOwnedGlobal, type GlobalLeaseTarget } from '../core/global-lease.ts';
import type { AuthStateClient } from '../core/auth-state-subscription.ts';

export export type ConversationSessionProfileRecord = Record<string, unknown> & { readonly id?: string | number | null };
type ConversationSessionProfile = NonNullable<ConversationListRecord['other_profile']> & ConversationSessionProfileRecord;
export type ConversationSessionConversation = ConversationListRecord & ConversationStateRecord & {
  readonly type?: string;
  readonly other_profile?: ConversationSessionProfile | null;
  readonly peer_profile?: ConversationSessionProfile | null;
  readonly other_user?: ConversationSessionProfile | null;
  readonly peer_user_id?: string | number | null;
  readonly other_user_id?: string | number | null;
  readonly members?: readonly ConversationSessionProfileRecord[];
  readonly member_profiles?: readonly ConversationSessionProfileRecord[];
};
export type ConversationSessionMessage = ConversationStateMessage & Record<string, unknown>;
export type ConversationSessionClient =
  & AuthStateClient
  & ProfileRepositoryClient
  & NonNullable<ConversationStateControllerOptions['client']>
  & NonNullable<ConversationShellOptions['client']>
  & NonNullable<ConstructorParameters<typeof ProfileRealtimeController>[0]>['client'];

export interface ConversationSessionWindow extends Window, GlobalLeaseTarget {
  renderConversationList?: (() => void) | null;
  getProfiles?: (ids: Array<string | number>) => Promise<Record<string, unknown>>;
  __RIM_FAVORITES_ROW_OWNED?: boolean;
  __RIM_CONVERSATION_SHELL_OWNED?: boolean;
  rimApplyConversationShell?: (conversation: ShellConversation, options?: ApplyAfterSelectionOptions) => unknown;
  currentChannel?: unknown;
}
export interface ConversationSessionContainer {
  value?(key: string, value: unknown): unknown;
  has?(key: string): boolean;
  get?(key: string): unknown;
}
export interface ConversationSessionLifecycle { add?(cleanup: () => unknown): unknown; }
export interface ConversationSessionEvents {
  on?(event: 'received' | 'sent', handler: (payload: ConversationStateE2EMessage) => unknown): (() => unknown) | void;
  on?(event: 'conversation.opened', handler: (payload: unknown) => unknown): (() => unknown) | void;
}
export interface ConversationSessionLogger {
  info?(event: string, context?: Record<string, unknown>): void;
  warn?(event: string, context?: Record<string, unknown>): void;
}
export interface ConversationSessionSurfaceDependencies {
  readonly repository: ConversationListControllerOptions['repository'] & ConversationStateControllerOptions['repository'];
  readonly client?: ConversationSessionClient | null;
  readonly getConversations: () => ConversationSessionConversation[];
  readonly setConversations?: (rows: ConversationListRecord[]) => void;
  readonly getUser: () => { readonly id?: string | number | null } | null;
  readonly getActiveConversation: () => ConversationSessionConversation | null;
  readonly getMessages: () => ConversationSessionMessage[];
  readonly e2eMessageStore?: ReturnType<NonNullable<ConversationStateControllerOptions['getE2EMessageStore']>>;
  readonly avatarUrlFor: (peer: ConversationListAvatarSource | null) => Promise<string | null>;
  readonly notify?: (message: string) => void;
  readonly logger?: ConversationSessionLogger | null;
  readonly container?: ConversationSessionContainer | null;
  readonly lifecycle?: ConversationSessionLifecycle | null;
  readonly events?: ConversationSessionEvents | null;
  readonly applyPeerAvatar?: NonNullable<ConstructorParameters<typeof ProfileRealtimeController>[0]>['applyPeerAvatar'];
  readonly getHeaderSequence?: () => number;
  readonly documentRef?: Document;
  readonly windowRef?: ConversationSessionWindow;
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
  windowRef = globalThis.window as unknown as ConversationSessionWindow
}: ConversationSessionSurfaceDependencies): {
  conversationList: ConversationListController;
  conversationState: ConversationStateController;
  conversationShell: ConversationShellController;
  profileRealtime: ProfileRealtimeController;
} {
  const win = windowRef;
  const globalCleanups: Array<() => void> = [];
  const bindGlobal = (key: string, handler: unknown): void => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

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
  bindGlobal('renderConversationList', renderConversationList);
  let profileRepository = null;
  if (client) {
    profileRepository = new ProfileRepository(client);
    try {
      if (container && !container.has?.('profileRepository')) {
        container.value?.('profileRepository', profileRepository);
      }
    } catch { /* ignore */ }
  } else if (container?.has?.('profileRepository')) {
    try { profileRepository = container.get?.('profileRepository') as ProfileRepository; } catch { /* ignore */ }
  }
  const getProfiles = async (ids: Array<string | number>) => {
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
  container?.value?.('conversationState', conversationState);
  const unsubscribeE2EPreviewEvents = (['received', 'sent'] as const).map(eventName =>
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
  bindGlobal('__RIM_CONVERSATION_SHELL_OWNED', true);
  bindGlobal('rimApplyConversationShell', (conversation: ShellConversation, options?: ApplyAfterSelectionOptions) =>
    conversationShell.applyAfterSelection(conversation, options));
  lifecycle?.add?.(() => conversationShell.dispose?.());

  const profileRealtimeShell = conversationShell as unknown as NonNullable<ConstructorParameters<typeof ProfileRealtimeController>[0]>['conversationShell'];
  const profileRealtime = new ProfileRealtimeController({
    client, getUser, getConversations, getActiveConversation, getMessages, conversationList,
    conversationShell: profileRealtimeShell, avatarUrlFor, applyPeerAvatar, getHeaderSequence,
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

  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });
  logger?.info?.('composition.conversationSessionSurface.bound', {});
  return { conversationList, conversationState, conversationShell, profileRealtime };
}
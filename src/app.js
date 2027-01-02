import { Container } from './core/container.js';
import { EventBus } from './core/event-bus.js';
import { Logger } from './core/logger.js';
import { HealthRegistry } from './core/health.js';
import { DisposableScope } from './core/disposable-scope.js';
import { ConversationRepository } from './infrastructure/supabase/conversation-repository.js';
import { MessageRepository } from './infrastructure/supabase/message-repository.js';
import { E2EScopeRepository } from './infrastructure/supabase/e2e-scope-repository.js';
import { RimE2EProtocolRuntime } from './security/e2e/signal-protocol-runtime.js';
import { SupabaseSignalProtocolRelay } from './security/e2e/supabase-signal-relay.js';
import { SupabaseE2EDeviceLinkClient } from './security/e2e/supabase-e2e-device-link-client.js';
import { RimE2ELocalMessageStore } from './security/e2e/local-message-store.js';
import { bindE2ELiveLab } from './security/e2e/e2e-live-lab.js';
import { parseE2ELabMarker } from './security/e2e/e2e-lab-marker.js';
import { E2EDiagnosticsReporter } from './security/e2e/e2e-diagnostics-reporter.js';
import { resolveChatHeader } from './application/resolve-chat-header.js';
import { PeerAvatarService } from './application/peer-avatar-service.js';
import { bindChatAudience } from './composition/chat-audience.js';
import { displayConversationTitle } from './domain/conversation.js';
import { bindSettingsSurface } from './composition/settings-surface.js';
import { bindChannelsSurface } from './composition/channels-surface.js';
import { bindFeedSurface } from './composition/feed-surface.js';
import { BotPlatformController } from './application/bot-platform-controller.js';
import { ZladenBotService } from './application/zladen-bot-service.js';
import { ZladenSettingsController } from './application/zladen-settings-controller.js';
import { bindGroupsSurface } from './composition/groups-surface.js';
import { bindCommunityCreationSurface } from './composition/community-creation-surface.js';
import { bindSocialSurface } from './composition/social-surface.js';
import { bindAdminSurface } from './composition/admin-surface.js';
import { bindShellSurface } from './composition/shell-surface.js';
import { bindMessageCommandsSurface } from './composition/message-commands-surface.js';
import { bindChatRuntimeSurface } from './composition/chat-runtime-surface.js';
import { bindAuthStateSubscription } from './core/auth-state-subscription.js';
import { bindMessageTimelineSurface } from './composition/message-timeline-surface.js';
import { bindConversationSessionSurface } from './composition/conversation-session-surface.js';
import { bindConversationOpenSurface } from './composition/conversation-open-surface.js';
import { bindFeaturesSurface } from './composition/features-surface.js';
import { bindLegacyEntrypointSurface } from './composition/legacy-entrypoint-surface.js';
import { ChannelRepository } from './infrastructure/supabase/channel-repository.js';
import { GroupRepository } from './infrastructure/supabase/group-repository.js';
import { GroupDirectoryRepository } from './infrastructure/supabase/group-directory-repository.js';
import { ChannelFeedRepository } from './infrastructure/supabase/channel-feed-repository.js';
import { ChannelSettingsRepository } from './infrastructure/supabase/channel-settings-repository.js';
import { createLegacyBridge } from './compatibility/legacy-bridge.js';
import { bindFinancialSurface } from './composition/financial-surface.js';

// Compatibility baseline retained for static regression contracts: 4.1.8-iteration.163; runtime release version follows package.json.
const legacy = createLegacyBridge(window.__RIM_LEGACY_CONTEXT);
const financialSurface = bindFinancialSurface({ client: legacy.db, getUser: legacy.getUser, notify: message => legacy.notify(message) });
const container = new Container();
const logger = new Logger({ version: '4.1.8-iteration.264' });
const events = new EventBus();
const health = new HealthRegistry();
const lifecycle = new DisposableScope({ onError: error => logger.error('lifecycle.dispose.failed', error) });
lifecycle.add(() => financialSurface.dispose());
container.value('db', legacy.db).value('logger', logger).value('events', events).value('health', health);
container.factory('conversationRepository', c => new ConversationRepository(c.get('db')));
container.factory('messageRepository', c => new MessageRepository(c.get('db'), { pageSize: 50 }));
// Peer identity verification is scope-specific. Signal transport readiness is separate:
// a connected production mailbox plus active participant devices permits encrypted prekey delivery.
container.factory('e2eScopeRepository', c => new E2EScopeRepository(c.get('db'), { protocolReady: false, isScopeVerified: scope => e2eSignalRuntime.isScopeVerified(scope), isTransportReady: () => e2eSignalRuntime.isTransportReady() }));
// Resolve the registered repository once and share the same instance across all composed surfaces.
const e2eScopeRepository = container.get('e2eScopeRepository');
// Signal Protocol SDK and the RIM-owned Supabase relay are loaded on demand.
// Scopes remain encrypted-only. Active device readiness plus the production Signal mailbox
// enables offline prekey delivery; challenge/ACK verifies peer identity separately.
const e2eMessageStore = new RimE2ELocalMessageStore({ getUser: legacy.getUser });
const e2eDiagnostics = new E2EDiagnosticsReporter({ client: legacy.db, getUser: legacy.getUser, logger });
// Keep the trusted-device transport lazy so unauthenticated startup needs no Functions API.
container.factory('e2eDeviceLinkClient', () => new SupabaseE2EDeviceLinkClient({ client: legacy.db }));
container.value('e2eDiagnostics', e2eDiagnostics);
const emitE2EMessage = (eventName, message) => {
  events.emit(eventName, message);
  try { window.dispatchEvent(new CustomEvent('rim:e2e-message', { detail: { eventName, message } })); } catch { /* non-browser test runtime */ }
};
const e2eSignalRuntime = new RimE2EProtocolRuntime({
  getUser: legacy.getUser,
  logger,
  messageStore: e2eMessageStore,
  diagnostics: e2eDiagnostics,
  relayFactory: ({ userId }) => new SupabaseSignalProtocolRelay({ client: legacy.db, userId, logger }),
  getDeviceLinkClient: () => container.get('e2eDeviceLinkClient'),
  requirePrimaryDeviceLinkProof: globalThis.__RIM_CONFIG__?.e2eDeviceLinkPrimaryProofEnabled === true || globalThis.RIM_CONFIG?.e2eDeviceLinkPrimaryProofEnabled === true || document.documentElement?.dataset?.e2eDeviceLinkPrimaryProofEnabled === 'true',
  onDecryptedMessage: async (envelope, context = {}) => {
    const localUserId = String(context.userId || '');
    if (!localUserId || String(legacy.getUser()?.id || '') !== localUserId) return;
    let payload = null;
    try { payload = JSON.parse(String(envelope?.content || '')); } catch { /* malformed and control frames are rejected by the local store */ }
    const isOwnSentSync = payload?.syncMessage?.type === 'sent'
      && String(envelope?.senderId || envelope?.senderUserId || '') === localUserId;
    if (!isOwnSentSync && ['rim.chat.text.v1', 'rim.chat.media.v1'].includes(payload?.type)) {
      const authorization = await e2eScopeRepository.authorizeIncomingMessage({
        conversationId: payload.conversationId, scopeType: payload.scopeType,
        scopeEpoch: payload.scopeEpoch,
        senderUserId: envelope?.senderId || envelope?.senderUserId,
        recipientId: payload.recipientId, localUserId
      });
      if (!authorization.ok) {
        void e2eDiagnostics.record('message_received', {
          status: 'error', code: 'incoming_scope_authorization_rejected',
          conversationId: String(payload.conversationId || ''),
          metadata: { scopeType: String(payload.scopeType || 'legacy_unknown') }
        });
        return;
      }
    }
    if (String(legacy.getUser()?.id || '') !== localUserId) return;
    const message = await e2eMessageStore.acceptIncoming(envelope, { expectedUserId: localUserId });
    if (message && String(legacy.getUser()?.id || '') === localUserId) {
      emitE2EMessage('received', message);
      const labMarker = parseE2ELabMarker(message.body || message.content || '');
      if (labMarker) {
        void e2eDiagnostics.record('lab_test_received', {
          status: 'success', code: 'lab_test_decrypted', deviceId: e2eSignalRuntime.deviceId || 1,
          metadata: { runId: labMarker.runId, scopeType: labMarker.scopeType }
        }).then(persisted => {
          try { window.dispatchEvent(new CustomEvent('rim:e2e-lab-audit-result', { detail: { runId: labMarker.runId, persisted: persisted === true } })); } catch { /* non-browser test runtime */ }
        }).catch(() => {
          try { window.dispatchEvent(new CustomEvent('rim:e2e-lab-audit-result', { detail: { runId: labMarker.runId, persisted: false } })); } catch { /* non-browser test runtime */ }
        });
      }
    }
  },
  onOutgoingMessage: message => emitE2EMessage('sent', message),
  authorizePeerVerification: async ({ scopeType, conversationId, senderUserId, localUserId }) => {
    const scopeInput = scopeType === 'direct'
      ? { type: 'direct', id: conversationId, is_secret: true }
      : scopeType === 'group'
        ? { type: 'group', id: conversationId, is_private: true }
        : { type: 'private_channel', id: conversationId, is_public: false };
    const scope = await container.get('e2eScopeRepository').getScope(scopeInput, localUserId);
    if (!scope.ok || scope.value?.scope?.e2e_mode !== 'required') return false;
    if (scopeType === 'direct' && scope.value?.scope?.is_secret !== true) return false;
    if (scopeType === 'group' && scope.value?.scope?.is_private !== true) return false;
    if (scopeType === 'private_channel' && scope.value?.scope?.is_public !== false) return false;
    return Array.isArray(scope.value?.memberUserIds)
      && scope.value.memberUserIds.includes(String(senderUserId));
  }
});
container.value('e2eSignalRuntime', e2eSignalRuntime).value('e2eMessageStore', e2eMessageStore);
const startE2ERuntimeForProtectedConversation = async conversation => {
  const userId = String(legacy.getUser()?.id || '');
  if (!userId || !(conversation?.is_secret === true || conversation?.e2e_mode === 'required' || conversation?.e2e_mode === 'pending')) return;
  try { await e2eSignalRuntime.startIncoming(); }
  catch (error) { void e2eDiagnostics.record('runtime_start_failed', { status: 'error', code: error?.code || 'E2E_RUNTIME_START', conversationId: conversation.id, metadata: { errorName: error?.name || 'Error' } }); logger.warn('e2e.runtime.protected_scope_start.failed', { message: error?.message || String(error) }); }
};
const stopE2EConversationListener = events.on('conversation.opened', payload => {
  const conversation = payload?.conversation;
  const moreButton = document.getElementById('rimChatMoreBtn');
  if (moreButton) moreButton.hidden = !conversation?.id;
  void startE2ERuntimeForProtectedConversation(conversation);
});
window.rimEnableE2EScope = async (scopeType, scopeId) => {
  const user = legacy.getUser();
  const type = String(scopeType || '');
  const id = String(scopeId || '');
  if (!user?.id || !id || !['group', 'private_channel'].includes(type)) { legacy.notify('E2E можно включить только для приватной группы или закрытого канала.'); return null; }
  const membershipTable = type === 'private_channel' ? 'channel_members' : 'conversation_members';
  const membershipKey = type === 'private_channel' ? 'channel_id' : 'conversation_id';
  try {
    const scopeInput = type === 'group' ? { type, id, is_private: true } : { type, id, is_public: false };
    const scopeRepository = container.get('e2eScopeRepository');
    const currentScope = await scopeRepository.getScope(scopeInput, user.id);
    if (!currentScope.ok) throw currentScope.error;
    if (currentScope.value.scope?.e2e_mode !== 'required' && currentScope.value.scope?.e2e_mode !== 'pending') {
      const pending = await scopeRepository.requestPending(scopeInput);
      if (!pending.ok) throw pending.error;
    }
    await e2eSignalRuntime.startIncoming();
    const members = await legacy.db.from(membershipTable).select('user_id').eq(membershipKey, id);
    if (members.error) throw members.error;
    const memberIds = [...new Set((members.data || []).map(row => String(row.user_id || '')).filter(Boolean))];
    if (!memberIds.includes(String(user.id)) || memberIds.length < 2) throw new Error('Не удалось подтвердить полный состав участников.');
    await e2eSignalRuntime.verifyScopeExchange({ type, id }, memberIds);
    if (currentScope.value.scope?.e2e_mode !== 'required') {
      const activated = await scopeRepository.activateScope(scopeInput);
      if (!activated.ok) throw activated.error;
    }
    const refreshed = await scopeRepository.getScope(scopeInput, user.id);
    if (!refreshed.ok) throw refreshed.error;
    const active = legacy.getActiveConversation();
    if (type === 'group' && active?.id === id) Object.assign(active, refreshed.value.scope);
    await window.renderMessages?.();
    legacy.notify('E2E включено. Все участники прошли проверку зашифрованного обмена; открытая отправка в этой переписке заблокирована.');
    return refreshed.value;
  } catch (error) {
    void e2eDiagnostics.record('peer_exchange_failed', { status: 'error', code: error?.code || 'E2E_SCOPE_ENABLE', conversationId: id, metadata: { scopeType: type, errorName: error?.name || 'Error' } });
    legacy.notify(error?.message || 'Не удалось включить E2E. Открытый текст не отправлялся.');
    return null;
  }
};
window.rimVerifyE2E = async () => {
  const conversation = legacy.getActiveConversation();
  const user = legacy.getUser();
  if (!user?.id || !conversation?.id) return null;
  if (conversation.type === 'group' && conversation.is_private === true) return window.rimEnableE2EScope('group', conversation.id);
  if (conversation.type === 'direct' && conversation.is_secret !== true && !['pending', 'required'].includes(conversation.e2e_mode)) {
    legacy.notify('Создай секретный чат через меню переписки, профиль пользователя или кнопку «Создать».');
    return null;
  }
  if (conversation.type !== 'direct' || !(conversation.is_secret === true || ['pending', 'required'].includes(conversation.e2e_mode))) { legacy.notify('Проверка доступна в секретном чате или приватной группе.'); return null; }
  try {
    const scope = await container.get('e2eScopeRepository').getScope({ type: 'direct', id: conversation.id, is_secret: true }, user.id);
    if (!scope.ok) throw scope.error;
    if (!scope.value.peerUserId) throw new Error('Не найден второй участник секретного чата.');
    if (!Array.isArray(scope.value.memberUserIds) || scope.value.memberUserIds.length !== 2) throw new Error('Не удалось подтвердить полный состав участников секретного чата.');
    const result = await e2eSignalRuntime.verifyScopeExchange({ type: 'direct', id: conversation.id }, scope.value.memberUserIds);
    legacy.notify('Подтверждён зашифрованный обмен со всеми участниками секретного чата.');
    return result;
  } catch (error) {
    void e2eDiagnostics.record('peer_exchange_failed', { status: 'error', code: error?.code || 'E2E_PEER_VERIFY', conversationId: conversation.id, metadata: { errorName: error?.name || 'Error' } });
    legacy.notify(error?.message || 'Не удалось подтвердить E2E-обмен.');
    return null;
  }
};
lifecycle.add(() => { stopE2EConversationListener?.(); try { delete window.rimEnableE2EScope; delete window.rimVerifyE2E; } catch {} });
const disposeE2ELiveLab = bindE2ELiveLab({ client: legacy.db, getUser: legacy.getUser, getActiveConversation: legacy.getActiveConversation, runtime: e2eSignalRuntime, diagnostics: e2eDiagnostics, documentRef: document, windowRef: window });
lifecycle.add(() => { try { disposeE2ELiveLab(); } catch { /* optional diagnostic surface */ } });
// Keep raw cryptographic runtime/store APIs inside the composition container.
// A global send hook would bypass scope policy and expose a premature send path.
const unsubscribeE2EAuth = bindAuthStateSubscription(legacy.db, event => {
  if (lifecycle.disposed) return;
  if (event === 'SIGNED_OUT') {
    void e2eDiagnostics.record('runtime_signed_out', { status: 'info' });
    void e2eSignalRuntime.dispose();
    e2eMessageStore.close();
  }
}, logger, 'e2e-runtime');
lifecycle.add(() => unsubscribeE2EAuth?.());
lifecycle.add(() => {
  e2eSignalRuntime.dispose();
  e2eMessageStore.close();
});
container.factory('channelRepository', c => new ChannelRepository(c.get('db')));
container.factory('groupRepository', c => new GroupRepository(c.get('db')));
container.factory('groupDirectoryRepository', c => new GroupDirectoryRepository(c.get('db')));
container.factory('channelFeedRepository', c => new ChannelFeedRepository(c.get('db')));
container.factory('channelSettingsRepository', c => new ChannelSettingsRepository(c.get('db')));

const socialSurface = bindSocialSurface({
  client: legacy.db,
  e2eScopeRepository,
  getUser: legacy.getUser,
  getMessages: legacy.getMessages,
  getConversations: legacy.getConversations,
  getActiveConversation: legacy.getActiveConversation,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const directChat = socialSurface.directChat;
const reportService = socialSurface.reportService;
const forwardMessages = socialSurface.forwardMessages;

const shellSurface = bindShellSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  onBeforeSignOut: async () => {
    try { conversationState.stopRealtime?.(); } catch { /* ignore */ }
    try { typingPresence.dispose?.(); } catch { /* ignore */ }
    try { readReceipts.dispose?.(); } catch { /* ignore */ }
  },
  documentRef: document,
  windowRef: window
});
const sessionLifecycle = shellSurface.sessionLifecycle;
const notificationPreferences = shellSurface.notificationPreferences;
const memberCard = shellSurface.memberCard;
const callsPlaceholder = shellSurface.callsPlaceholder;
const navigationPages = shellSurface.navigationPages;
const composeChat = shellSurface.composeChat;
const imperialCabinet = shellSurface.imperialCabinet;
const searchController = shellSurface.searchController;

// Composition: chat info + pinned messages ownership.
const chatAudience = bindChatAudience({
  client: legacy.db,
  getUser: legacy.getUser,
  getActiveConversation: legacy.getActiveConversation,
  getConversationList: legacy.getConversations,
  getProfiles: ids => window.getProfiles?.(ids) || {},
  conversationTitle: displayConversationTitle,
  showModal: html => window.showModal?.(html),
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  windowRef: window
});
const pinnedMessages = chatAudience.pinnedMessages;

const settingsSurface = bindSettingsSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  e2eRuntime: e2eSignalRuntime,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window,
  isImperator: () => window.isImperator?.() || false,
  getProfile: () => {
    try { return window.currentProfile || null; } catch { return null; }
  },
  setProfile: profile => {
    try { window.currentProfile = profile; } catch { /* ignore */ }
    try { globalThis.currentProfile = profile; } catch { /* ignore */ }
  }
});
const appearancePreferences = settingsSurface.appearancePreferences;
const privacySettings = settingsSurface.privacySettings;
const profileController = settingsSurface.profileController;
const blockList = settingsSurface.blockList;


const adminSurface = bindAdminSurface({
  client: legacy.db,
  e2eDiagnostics,
  getUser: legacy.getUser,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const imperialSession = adminSurface.imperialSession;
const adminCommands = adminSurface.adminCommands;


health.register('supabase-data-api', async () => { const { error } = await legacy.db.from('profiles').select('id').limit(1); if (error) throw error; });
health.register('local-indexeddb', async () => { if (!('indexedDB' in window)) throw new Error('IndexedDB unavailable'); });

// Direct-message identity is resolved before and after the legacy loader.
const repository = container.get('conversationRepository');
const messageRepository = container.get('messageRepository');
// Legacy UI keeps its public entry point, while membership-scoped data access belongs
// to the modular repository. The database's RLS policies remain authoritative.
window.rimResolveConversationForOpen = async (conversationId, userId) => {
  const result = await repository.getAccessibleConversation(conversationId, userId);
  if (!result.ok) throw result.error;
  return result.value;
};
const peerAvatars = new PeerAvatarService({
  storage: legacy.db.storage,
  logger
});
container.value('peerAvatars', peerAvatars);
lifecycle.add(() => peerAvatars.dispose());
const avatarUrlFor = peer => peerAvatars.urlFor(peer);
const applyPeerAvatar = (node, peer, fallback, sequence) =>
  peerAvatars.apply(node, peer, fallback, sequence ?? peerAvatars.getHeaderSequence());
let headerSequence = 0;
const setHeaderSequence = value => {
  headerSequence = value;
  peerAvatars.setHeaderSequence(value);
};

const sessionSurface = bindConversationSessionSurface({
  repository,
  client: legacy.db,
  getConversations: legacy.getConversations,
  setConversations: legacy.setConversations,
  getUser: legacy.getUser,
  getActiveConversation: legacy.getActiveConversation,
  getMessages: legacy.getMessages,
  e2eMessageStore,
  avatarUrlFor,
  applyPeerAvatar,
  getHeaderSequence: () => headerSequence,
  events,
  documentRef: document,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  windowRef: window
});
const conversationList = sessionSurface.conversationList;
const conversationState = sessionSurface.conversationState;
const conversationShell = sessionSurface.conversationShell;

// The first-party Zladen chat is installed server-side once the system identity is provisioned.
const zladenBot = new ZladenBotService({ client: legacy.db, getUser: legacy.getUser, logger });
container.value('zladenBot', zladenBot);
window.rimZladenBot = zladenBot;
const zladenSettings = new ZladenSettingsController({ service: zladenBot, isOwner: () => window.isImperator?.() === true, notify: message => legacy.notify(message), documentRef: document, windowRef: window });
window.rimOpenZladenSettings = () => zladenSettings.open();
container.value('zladenSettings', zladenSettings);
const ensureZladenChat = async () => {
  const result = await zladenBot.install();
  if (result.ok && result.value?.installed) {
    try { await conversationList.load(); } catch { /* the ordinary chat list can retry independently */ }
  }
  return result;
};
window.rimOpenZladenChat = async () => {
  const result = await ensureZladenChat();
  if (!result?.ok) {
    legacy.notify(result?.error?.message || 'Не удалось открыть личный чат со Злыдей.');
    return result;
  }
  if (result.value?.installed !== true) {
    legacy.notify('Чат Злыди не активен. Проверьте состояние бота в настройках.');
    return result;
  }
  const conversationId = result.value?.conversation_id;
  if (!conversationId) {
    legacy.notify('Системный чат Злыди пока не создан.');
    return result;
  }
  await conversationList.load();
  await window.openConversation?.(conversationId);
  return result;
};
const zladenGroupPickerRoot = document.getElementById('modalRoot');
const zladenGroupPickerHandler = async event => {
  const groupButton = event.target?.closest?.('[data-rim-add-zladen-group]');
  if (groupButton) {
    const groupId = groupButton.dataset?.rimAddZladenGroup;
    if (!groupId || groupButton.disabled) return;
    groupButton.disabled = true;
    const label = groupButton.querySelector?.('[data-rim-zladen-add-label]');
    if (label) label.textContent = 'Подключаем…';
    window.closeModal?.();
    try {
      const result = await window.rimGroupAddZladen?.(groupId);
      if (result?.ok) {
        await window.rimOpenZladenConsole?.(groupId);
        return;
      }
      await window.rimOpenZladenGroupPicker?.();
    } catch (error) {
      logger.warn('zladen.group_picker.add_failed', { message: error?.message || String(error) });
      legacy.notify('Не удалось подключить Злыдю. Проверьте права владельца или администратора и повторите попытку.');
      await window.rimOpenZladenGroupPicker?.();
    }
    return;
  }
  if (event.target?.closest?.('[data-rim-close-modal]')) window.closeModal?.();
};
zladenGroupPickerRoot?.addEventListener?.('click', zladenGroupPickerHandler);
lifecycle.add(() => zladenGroupPickerRoot?.removeEventListener?.('click', zladenGroupPickerHandler));
window.rimOpenZladenGroupPicker = async () => {
  await conversationList.load();
  const groups = (legacy.getConversations() || []).filter(row =>
    row?.type === 'group' && !['pending', 'required'].includes(String(row.e2e_mode || 'off'))
  );
  if (!groups.length) {
    legacy.notify('Нет доступных обычных групп. Создайте группу или завершите E2E-настройку.');
    return null;
  }
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const rows = groups.map(group =>
    `<button type="button" class="rim-zp-group" data-rim-add-zladen-group="${esc(group.id)}" aria-label="Подключить Злыдю к группе ${esc(group.title || 'Группа')}"><span class="rim-zp-avatar" aria-hidden="true">З</span><span class="rim-zp-copy"><b>${esc(group.title || 'Группа')}</b><small>${Number.isFinite(Number(group.member_count)) ? esc(group.member_count + ' участников') : 'Обычная группа RIM'}</small></span><span class="rim-zp-add" data-rim-zladen-add-label>Подключить</span></button>`
  ).join('');
  window.showModal?.(
    '<style>' +
    '.rim-zp-wrap{padding:clamp(14px,3vw,24px);color:var(--text)}.rim-zp-head{display:flex;align-items:center;gap:13px;margin-bottom:14px}.rim-zp-mark{display:grid;place-items:center;width:48px;height:48px;border-radius:15px;background:linear-gradient(145deg,var(--gold),var(--gold2));color:#21190c;font-size:25px;font-weight:900}.rim-zp-head h2{margin:0;font-size:22px}.rim-zp-head p{margin:5px 0 0;color:var(--muted);font-size:13px;line-height:1.45}.rim-zp-steps{display:grid;gap:8px;margin:14px 0;padding:13px;border:1px solid var(--border);border-radius:14px;background:var(--panel2)}.rim-zp-step{display:flex;gap:9px;align-items:center;font-size:13px}.rim-zp-step i{display:grid;place-items:center;width:22px;height:22px;border-radius:8px;background:var(--surface);color:var(--gold);font-style:normal;font-weight:800}.rim-zp-list{display:grid;gap:8px;max-height:42dvh;overflow:auto}.rim-zp-group{display:flex;align-items:center;gap:10px;width:100%;padding:11px;border:1px solid var(--border);border-radius:13px;background:var(--panel2);color:var(--text);text-align:left}.rim-zp-group:disabled{opacity:.55}.rim-zp-avatar{display:grid;place-items:center;flex:none;width:38px;height:38px;border-radius:12px;background:var(--surface);color:var(--gold);font-weight:900}.rim-zp-copy{flex:1;min-width:0}.rim-zp-copy b,.rim-zp-copy small{display:block;overflow-wrap:anywhere}.rim-zp-copy small{margin-top:3px;color:var(--muted);font-size:11px}.rim-zp-add{font-size:12px;font-weight:800;color:var(--gold);white-space:nowrap}.rim-zp-cancel{width:100%;margin-top:12px;padding:11px;border:1px solid var(--border);border-radius:12px;background:transparent;color:inherit}' +
    '</style><section class="rim-zp-wrap"><header class="rim-zp-head"><div class="rim-zp-mark" aria-hidden="true">З</div><div><h2>Подключить Злыдю</h2><p>Выберите обычную группу, в которой вы владелец или администратор.</p></div></header>' +
    '<div class="rim-zp-steps"><div class="rim-zp-step"><i>1</i><span>Выберите группу RIM.</span></div><div class="rim-zp-step"><i>2</i><span>Злыдя подключится как обычный участник.</span></div><div class="rim-zp-step"><i>3</i><span>Откройте панель и настройте команды и фильтры.</span></div></div>' +
    '<p class="feature-small">Злыдя не получает права администратора автоматически. Выдавайте ему только необходимые полномочия. В E2E-защищённых группах бот не устанавливается.</p>' +
    '<div class="rim-zp-list">' + rows + '</div><button class="rim-zp-cancel" type="button" data-rim-close-modal="1">Отмена</button></section>'
  );
  return groups.length;
};
if (legacy.getUser()?.id) void ensureZladenChat();
const unsubscribeZladenAuth = bindAuthStateSubscription(legacy.db, event => {
  if (!lifecycle.disposed && event === 'SIGNED_IN') void ensureZladenChat();
}, logger, 'zladen-chat');
lifecycle.add(() => unsubscribeZladenAuth?.());
lifecycle.add(() => { try {
  delete window.rimZladenBot;
  delete window.rimOpenZladenSettings;
  delete window.rimOpenZladenChat;
  delete window.rimOpenZladenGroupPicker;
} catch { /* ignore */ } });

const featuresSurface = bindFeaturesSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  getMessages: () => {
    return legacy.getMessages() || [];
  },
  conversationList,
  logger,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const favorites = featuresSurface.favorites;
const writer = featuresSurface.writer;
const music = featuresSurface.music;

window.RIM = Object.freeze({
  version: '4.1.8-iteration.264',
  container,
  events,
  logger,
  health,
  lifecycle,
  features: Object.freeze({ favorites, music, writer }),
  diagnostics: async () => health.run(),
  dispose: () => lifecycle.dispose()
});


const channelsSurface = bindChannelsSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const channelDirectory = channelsSurface.channelDirectory;
const channelFeed = channelsSurface.channelFeed;
const channelSettings = channelsSurface.channelSettings;
const channelCommands = channelsSurface.channelCommands;
const feedSurface = bindFeedSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
// Public channel deep links: /?channel=<uuid>&post=<uuid>.
const rimDeepLink = new URLSearchParams(window.location.search || '');
const rimDeepChannel = rimDeepLink.get('channel');
const rimDeepPost = rimDeepLink.get('post');
let rimDeepLinkHandled = false;
const openRimDeepLink = async () => {
  if (rimDeepLinkHandled || !rimDeepChannel || !legacy.getUser()?.id) return;
  rimDeepLinkHandled = true;
  try {
    await window.openChannel?.(rimDeepChannel);
    if (rimDeepPost) {
      const target = [...document.querySelectorAll('[data-rim-post-id]')].find(node => String(node.dataset.rimPostId) === String(rimDeepPost));
      target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  } catch (error) { logger.warn('channel.deep_link.open.failed', { message: error?.message }); }
};
void openRimDeepLink();
const unsubscribeDeepLinkAuth = bindAuthStateSubscription(legacy.db, event => {
  if (!lifecycle.disposed && event === 'SIGNED_IN') void openRimDeepLink();
}, logger, 'deep-link');
lifecycle.add(() => unsubscribeDeepLinkAuth?.());
const groupsSurface = bindGroupsSurface({
  client: legacy.db,
  getUser: legacy.getUser,
  getConversations: legacy.getConversations,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const groupSettings = groupsSurface.groupSettings;
const groupCommands = groupsSurface.groupCommands;
bindCommunityCreationSurface({
  client: legacy.db,
  groupCommands,
  channelCommands,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});

let botPlatform = null;
try {
  botPlatform = new BotPlatformController({ client: legacy.db, documentRef: document, notify: message => legacy.notify(message), logger });
  window.rimOpenBots = () => botPlatform.open();
  container.value('botPlatform', botPlatform);
  lifecycle.add(() => botPlatform?.dispose?.());
} catch (error) {
  logger.warn('composition.botPlatform.optional_bind_failed', { message: error?.message || String(error) });
  window.rimOpenBots = () => legacy.notify('Раздел ботов временно недоступен.');
}



const unsubscribeDirectoryAuth = bindAuthStateSubscription(legacy.db, event => {
  if (lifecycle.disposed || event !== 'SIGNED_OUT') return;
  channelDirectory.invalidate();
  groupSettings.invalidate();
  channelFeed.invalidate();
  channelFeed.close();
  channelSettings.invalidate();
}, logger, 'directory-cache');
lifecycle.add(() => unsubscribeDirectoryAuth?.());
const timelineSurface = bindMessageTimelineSurface({
  messageRepository,
  storageClient: legacy.db.storage,
  loadLocalMessages: (conversation, options = {}) => e2eMessageStore.getConversation(conversation.id, { limit: options.limit || 500 }),
  e2eMessageStore,
  getUser: legacy.getUser,
  getActiveConversation: legacy.getActiveConversation,
  getMessages: legacy.getMessages,
  setMessages: legacy.setMessages,
  setReplyTarget: legacy.setReplyTarget,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window,
  renderMessages: () => window.renderMessages?.(),
  openConversation: id => window.openConversation?.(id),
  markConversationRead: () => window.markConversationRead?.(),
  pageSize: 50
});
const timeline = timelineSurface.timeline;

const CHAT_WALLPAPERS = Object.freeze({
  dusk: 'linear-gradient(145deg, #18243a, #33465b)',
  forest: 'linear-gradient(145deg, #142b27, #31564b)',
  plum: 'linear-gradient(145deg, #302039, #62425f)',
  sand: 'linear-gradient(145deg, #40372d, #75634b)',
  plain: 'transparent'
});
const chatWallpaperKey = conversation => {
  const userId = String(legacy.getUser()?.id || '');
  return userId && conversation?.id ? 'rim_chat_wallpaper_v1:' + userId + ':' + String(conversation.id) : '';
};
const applyChatWallpaper = conversation => {
  const target = document.getElementById('messages');
  const key = chatWallpaperKey(conversation);
  if (!target || !key) return;
  let choice = 'plain';
  try { choice = window.localStorage.getItem(key) || 'plain'; } catch { /* storage may be disabled */ }
  target.style.background = CHAT_WALLPAPERS[choice] || CHAT_WALLPAPERS.plain;
};
window.openPersonalWallpaper = () => {
  const conversation = legacy.getActiveConversation();
  if (!conversation?.id) { legacy.notify('Сначала открой переписку.'); return; }
  const options = [
    ['dusk', 'Сумерки'], ['forest', 'Лес'], ['plum', 'Слива'], ['sand', 'Песок'], ['plain', 'Стандартные']
  ];
  const html = '<h2 class="modal-title">Обои чата</h2><p class="feature-small">Настройка сохраняется только в твоём аккаунте и для этой переписки.</p>' +
    options.map(([key, label]) => '<button type="button" class="action-btn" style="width:100%;margin:4px 0" data-rim-wallpaper="' + key + '">' + label + '</button>').join('') +
    '<button type="button" class="action-btn" style="width:100%;margin-top:8px" data-rim-wallpaper-close>Закрыть</button>';
  window.showModal?.(html);
};
window.rimOpenChatMenu = () => {
  const conversation = legacy.getActiveConversation();
  const blurPreviews = window.privacySettings?.readLocal?.()?.blurLastMessagePreviews === true;
  if (!conversation?.id) { legacy.notify('Сначала открой переписку.'); return; }
  const secretAction = conversation.type === 'direct' && conversation.is_secret !== true && !['pending', 'required'].includes(conversation.e2e_mode)
    ? '<button type="button" class="action-btn" style="width:100%;margin:4px 0" data-rim-chat-menu-action="secret">Создать секретный чат с пользователем</button>'
    : '';
  const html = '<h2 class="modal-title">Действия чата</h2>' + secretAction +
    '<button type="button" class="action-btn" style="width:100%;margin:4px 0" data-rim-chat-menu-action="wallpaper">🖼 Изменить обои</button>' +
    '<button type="button" class="action-btn" style="width:100%;margin:4px 0" data-rim-chat-menu-action="search">⌕ Розыскъ — поиск по переписке</button>' +
    '<button type="button" class="action-btn" style="width:100%;margin:4px 0" data-rim-chat-menu-action="preview-blur">' + (blurPreviews ? '◉ Показать текст последних сообщений' : '◌ Размывать текст последних сообщений') + '</button>' +
    '<button type="button" class="action-btn danger-btn" style="width:100%;margin:4px 0" data-rim-chat-menu-action="delete">Удалить чат у меня</button>' +
    '<button type="button" class="action-btn" style="width:100%;margin-top:8px" data-rim-chat-menu-action="close">Закрыть</button>';
  window.showModal?.(html);
};
const chatMenuRoot = document.getElementById('modalRoot');
const handleChatMenuClick = async event => {
  const wallpaper = event.target?.closest?.('[data-rim-wallpaper]');
  if (wallpaper && chatMenuRoot?.contains?.(wallpaper)) {
    const conversation = legacy.getActiveConversation();
    const key = chatWallpaperKey(conversation);
    if (!key) return;
    try { window.localStorage.setItem(key, wallpaper.dataset.rimWallpaper || 'plain'); } catch { legacy.notify('Не удалось сохранить обои на этом устройстве.'); return; }
    window.closeModal?.();
    applyChatWallpaper(conversation);
    return;
  }
  if (event.target?.closest?.('[data-rim-wallpaper-close]')) { window.closeModal?.(); return; }
  const button = event.target?.closest?.('[data-rim-chat-menu-action]');
  if (!button || !chatMenuRoot?.contains?.(button)) return;
  const action = button.dataset.rimChatMenuAction;
  const conversation = legacy.getActiveConversation();
  if (action === 'close') { window.closeModal?.(); return; }
  if (!conversation?.id) { window.closeModal?.(); return; }
  if (action === 'wallpaper') { window.closeModal?.(); window.openPersonalWallpaper?.(); return; }
  if (action === 'search') { window.closeModal?.(); window.rimSearchInConversation?.(); return; }
  if (action === 'preview-blur') {
    const service = window.privacySettings;
    if (typeof service?.setBlurLastMessagePreviews !== 'function') {
      legacy.notify('Настройка превью временно недоступна.');
      return;
    }
    const enabled = service.setBlurLastMessagePreviews(
      service.readLocal?.()?.blurLastMessagePreviews !== true
    );
    window.closeModal?.();
    conversationList.paintList?.();
    legacy.notify(enabled.blurLastMessagePreviews
      ? 'Текст последних сообщений размыт во всём списке чатов.'
      : 'Текст последних сообщений снова отображается.');
    return;
  }
  if (action === 'secret') {
    if (conversation.type !== 'direct' || conversation.is_secret === true || ['pending', 'required'].includes(conversation.e2e_mode)) return;
    const user = legacy.getUser();
    const members = await legacy.db.from('conversation_members').select('user_id').eq('conversation_id', conversation.id);
    if (members.error) { legacy.notify(members.error.message || 'Не удалось определить собеседника.'); return; }
    const peerId = (members.data || []).map(row => String(row.user_id || '')).find(id => id && id !== String(user?.id || ''));
    window.closeModal?.();
    if (!peerId) { legacy.notify('Не удалось определить собеседника.'); return; }
    await window.startSecretChatWith?.(peerId);
    return;
  }
  if (action === 'delete') {
    const user = legacy.getUser();
    if (!user?.id) return;
    if (typeof window.confirm === 'function' && !window.confirm('Удалить эту переписку только из твоего списка? У собеседника она останется.')) return;
    const isChannel = conversation.type === 'channel';
    const table = isChannel ? 'channel_members' : 'conversation_members';
    const key = isChannel ? 'channel_id' : 'conversation_id';
    const removed = await legacy.db.from(table).delete().eq(key, conversation.id).eq('user_id', user.id);
    if (removed.error) { legacy.notify(removed.error.message || 'Не удалось удалить переписку.'); return; }
    let localHistoryRemoved = true;
    try {
      await e2eMessageStore.removeConversation(conversation.id, { expectedUserId: user.id });
    } catch (error) {
      localHistoryRemoved = false;
      logger?.warn?.('chat.delete.local_e2e_history_failed', { message: error?.message || String(error) });
    }
    const wallpaperKey = chatWallpaperKey(conversation);
    try { if (wallpaperKey) window.localStorage.removeItem(wallpaperKey); } catch { /* local preference cleanup is best effort */ }
    const messagesRoot = document.getElementById('messages');
    if (messagesRoot) messagesRoot.style.background = 'transparent';
    window.closeModal?.();
    try { await window.loadConversations?.(); } catch { /* list refresh is best effort */ }
    window.backToChats?.();
    legacy.notify(localHistoryRemoved
      ? 'Переписка удалена из твоего списка вместе с локальной E2E-историей.'
      : 'Переписка удалена из списка, но локальную E2E-историю очистить не удалось.');
  }
};
// DOM event targets ignore promises returned by async listeners. Observe failures here
// so a transient Supabase/network rejection cannot become an unhandled rejection.
const onChatMenuClick = event => {
  void handleChatMenuClick(event).catch(error => {
    const action = event?.target?.closest?.('[data-rim-chat-menu-action]')?.dataset?.rimChatMenuAction || 'unknown';
    logger.error('chat.menu.action.failed', { action, message: error?.message || String(error) });
    legacy.notify('Не удалось выполнить действие чата. Попробуй ещё раз.');
  });
};
chatMenuRoot?.addEventListener?.('click', onChatMenuClick);
lifecycle.add(() => chatMenuRoot?.removeEventListener?.('click', onChatMenuClick));
const stopWallpaperSync = events.on('conversation.opened', payload => applyChatWallpaper(payload?.conversation));
lifecycle.add(() => stopWallpaperSync?.());
const replyTargets = timelineSurface.replyTargets;
const loadAndMarkActiveTimeline = timelineSurface.loadAndMarkActiveTimeline;

const messageCommandsSurface = bindMessageCommandsSurface({
  messageRepository,
  replyTargets,
  e2eScopeRepository: container.get('e2eScopeRepository'),
  e2eRuntime: e2eSignalRuntime,
  e2eEncryptedMediaStorageEnabled: globalThis.__RIM_CONFIG__?.e2eEncryptedMediaStorageEnabled !== false,
  storage: legacy.db.storage,
  client: legacy.db,
  getUser: legacy.getUser,
  getConversation: legacy.getActiveConversation,
  getConversations: legacy.getConversations,
  getReplyTarget: legacy.getReplyTarget,
  setReplyTarget: legacy.setReplyTarget,
  getMessages: legacy.getMessages,
  setMessages: legacy.setMessages,
  getTopicId: () => {
    try { return window.activeTopicId || null; } catch { return null; }
  },
  renderMessages: () => window.renderMessages?.(),
  loadMessages: timelineSurface.loadAndMarkActiveTimeline,
  resizeComposer: input => window.resizeComposer?.(input),
  cancelReply: () => replyTargets.cancel(),
  noteOutgoing: async () => {
    try { await conversationState.hydrateActivity?.(); }
    catch (error) {
      logger?.warn?.('conversation.activity.outgoing_hydration.failed', { message: error?.message || String(error) });
    }
    try { conversationState.sort?.(); }
    catch (error) {
      logger?.warn?.('conversation.activity.outgoing_sort.failed', { message: error?.message || String(error) });
    }
    try { await conversationState.refreshUnread?.(); }
    catch (error) {
      logger?.warn?.('conversation.activity.outgoing_unread_refresh.failed', { message: error?.message || String(error) });
    }
  },
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const messageCommands = messageCommandsSurface.messageCommands;

const unsubscribeTimelineAuth = bindAuthStateSubscription(legacy.db, event => {
  if (event === 'SIGNED_OUT' && !lifecycle.disposed) {
    timeline.clearMemoryCache?.();
    lifecycle.timeout(() => {
      void timeline.unsubscribe().catch(error => logger.warn('timeline.signout.cleanup.failed', { message: error?.message }));
    }, 0);
  }
}, logger, 'message-timeline');
lifecycle.add(() => unsubscribeTimelineAuth?.());


const chatRuntime = bindChatRuntimeSurface({
  client: legacy.db,
  pinnedMessages,
  e2eScopeRepository,
  e2eRuntime: e2eSignalRuntime,
  e2eEncryptedMediaStorageEnabled: globalThis.__RIM_CONFIG__?.e2eEncryptedMediaStorageEnabled !== false,
  getUser: legacy.getUser,
  getActiveConversation: legacy.getActiveConversation,
  getMessages: legacy.getMessages,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  documentRef: document,
  windowRef: window
});
const readReceipts = chatRuntime.readReceipts;
const messageDecorations = chatRuntime.messageDecorations;
const messageListRenderer = chatRuntime.messageListRenderer;
const voiceMessages = chatRuntime.voiceMessages;
const typingPresence = chatRuntime.typingPresence;
const ownPresence = chatRuntime.ownPresence;

const entrypointSurface = bindLegacyEntrypointSurface({
  conversationList,
  conversationState,
  messageListRenderer,
  messageDecorations,
  readReceipts,
  logger,
  lifecycle,
  windowRef: window
});
const entrypoints = entrypointSurface.entrypoints;
lifecycle.add(() => readReceipts.dispose());


const unsubscribeChatStateAuth = bindAuthStateSubscription(legacy.db, event => {
  if (lifecycle.disposed || event !== 'SIGNED_OUT') return;
  typingPresence.unbind().catch(() => {});
  conversationState.stopRealtime().catch(error => logger.warn('chat.state.signout.cleanup.failed', { message: error?.message }));
}, logger, 'chat-state');
lifecycle.add(() => unsubscribeChatStateAuth?.());

const openSurface = bindConversationOpenSurface({
  repository,
  conversationShell,
  getUser: legacy.getUser,
  getConversations: legacy.getConversations,
  setConversations: legacy.setConversations,
  getActiveConversation: legacy.getActiveConversation,
  setActiveConversation: legacy.setActiveConversation,
  setReplyTarget: legacy.setReplyTarget,
  resolveChatHeader,
  applyPeerAvatar,
  getHeaderSequence: () => headerSequence,
  setHeaderSequence: setHeaderSequence,
  onBeforeOpen: async ({ sequence }) => {
    if (document.getElementById('rimWorkspaceOverlay')) await writer.closeForNavigation();
    favorites.close();
    return true;
  },
  readReceipts,
  typingPresence,
  events,
  client: legacy.db,
  loadMessages: timelineSurface.loadActiveTimeline,
  subscribeMessages: options => timelineSurface.timeline.subscribe(options),
  markRead: () => conversationState.markActiveConversationRead(),
  cancelReply: () => replyTargets.cancel(),
  resizeComposer: input => window.resizeComposer?.(input),
  draftStorage: window.localStorage,
  notify: message => legacy.notify(message),
  logger,
  container,
  lifecycle,
  entrypoints,
  renderConversationList: () => conversationList.paintList(),
  documentRef: document,
  windowRef: window
});
const conversationNavigation = openSurface.conversationNavigation;
const conversationOpenService = openSurface.conversationOpenService;
const conversationOpen = openSurface.conversationOpen;



logger.info('app.ready', { modules: ['core', 'supabase-adapter', 'chat-identity', 'conversation-list', 'message-timeline-pagination', 'incremental-realtime', 'message-command-service', 'legacy-loader-unification', 'timeline-race-reconciliation', 'conversation-state-projection', 'conversation-open-coordinator', 'conversation-navigation-state', 'read-receipts', 'channel-directory', 'group-settings', 'channel-feed', 'channel-settings', 'typing-presence', 'voice-messages', 'admin-commands', 'legacy-entrypoint-registry', 'favorites', 'lite-writer', 'local-music'] });
// Resolve the classic bootstrap barrier only after every application surface
// and every global compatibility wrapper has been installed. This prevents a
// fast Supabase session restore from running the temporary no-op chat loader.
window.__rimMarkAppModulesReady?.();
window.dispatchEvent(new CustomEvent('rim:ready', { detail: { version: '4.1.8-iteration.264' } }));

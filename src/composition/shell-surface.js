/**
 * Composition: app shell services — session, notifications, nav, compose, member card, calls, search, imperial cabinet.
 */
import { bindOwnedGlobal } from '../core/global-lease.js';
import { SessionLifecycleService } from '../application/session-lifecycle-service.js';
import { NotificationPreferencesService } from '../application/notification-preferences-service.js';
import { MemberCardController } from '../application/member-card-controller.js';
import { CallsPlaceholderController } from '../application/calls-placeholder-controller.js';
import { NavigationPagesController } from '../application/navigation-pages-controller.js';
import { ComposeChatService } from '../application/compose-chat-service.js';
import { ImperialCabinetController } from '../application/imperial-cabinet-controller.js';
import { ImperialFeaturesController } from '../application/imperial-features-controller.js';
import { AuthFormController } from '../application/auth-form-controller.js';
import { SearchController } from '../application/search-controller.js';
import { TabbarController } from '../application/tabbar-controller.js';
import { ShellPageController } from '../application/shell-page-controller.js';
import { ShellModalController } from '../application/shell-modal-controller.js';
import { NavigationSectionController } from '../application/navigation-section-controller.js';
import { ComposerChromeController } from '../application/composer-chrome-controller.js';
import { ViewportController } from '../application/viewport-controller.js';
import { AppBootstrapController } from '../application/app-bootstrap-controller.js';
import { ConnectionStatusController } from '../application/connection-status-controller.js';

/**
 * @param {object} deps
 */
export function bindShellSurface({
  client = null,
  getUser,
  notify,
  logger,
  container,
  lifecycle,
  onBeforeSignOut = async () => {},
  documentRef = globalThis.document,
  windowRef = globalThis.window
} = {}) {
  const win = windowRef;
  const globalCleanups = [];
  const bindGlobal = (key, handler) => {
    globalCleanups.push(bindOwnedGlobal(win, key, handler));
  };

  const sessionLifecycle = new SessionLifecycleService({
    client,
    notify,
    onBeforeSignOut,
    logger
  });
  container?.value?.('sessionLifecycle', sessionLifecycle);
  bindGlobal('signOut', () => sessionLifecycle.signOut());

  const shellModal = new ShellModalController({ documentRef, windowRef: win });
  shellModal.bindGlobals();
  container?.value?.('shellModal', shellModal);
  lifecycle?.add?.(() => shellModal.dispose());


  // The early entrypoint already owns the auth controller and processes
  // Telegram's one-time callback. Reuse it; never create a second callback consumer.
  const authForm = win.__RIM_AUTH_FORM_CONTROLLER || new AuthFormController({
    client,
    documentRef,
    windowRef: win,
    onSignedIn: async user => {
      win.currentUser = user;
      const startup = typeof win.initializeApp === 'function' ? win.initializeApp() : Promise.resolve();
      await startup;
      await win.rimMaybeShowSecurityOnboarding?.();
    },
    logger
  });
  if (!win.__RIM_AUTH_FORM_CONTROLLER) {
    authForm.bindGlobals();
    win.__RIM_AUTH_FORM_CONTROLLER = authForm;
  }
  container?.value?.('authForm', authForm);

  const appBootstrap = new AppBootstrapController({
    documentRef,
    windowRef: win,
    getUser,
    loadProfile: async () => { await win.loadProfile?.(); },
    loadSettings: async () => { await win.loadSettings?.(); },
    loadConversations: async () => { await win.loadConversations?.(); },
    loadChannels: async () => { await win.loadChannels?.(); },
    notify,
    logger,
    mirrorState: () => { try { win.__rimMirrorLegacyState?.(); } catch {} }
  });
  appBootstrap.bindGlobals();
  container?.value?.('appBootstrap', appBootstrap);
  lifecycle?.add?.(() => appBootstrap.dispose());



  const notificationPreferences = new NotificationPreferencesService({
    client,
    getUser,
    notify,
    logger
  });
  container?.value?.('notificationPreferences', notificationPreferences);
  bindGlobal('__RIM_NOTIFICATION_PREFS_OWNED', true);
  bindGlobal('openNotificationSettings', () => notificationPreferences.open());
  bindGlobal('saveNotificationSettings', async () => {
    const result = await notificationPreferences.saveFromDom();
    if (!result.ok) notify?.(result.error?.message || 'Не удалось сохранить настройки');
    return result;
  });
  bindGlobal('subscribePushLocally', async () => {
    const result = await notificationPreferences.subscribePush();
    if (!result.ok) notify?.(result.error?.message || 'Не удалось подключить push');
    return result;
  });
  bindGlobal('unsubscribePushLocally', async () => {
    const result = await notificationPreferences.unsubscribePush();
    if (!result.ok) notify?.(result.error?.message || 'Не удалось отключить push');
    return result;
  });

  const memberCard = new MemberCardController({
    client,
    getUser,
    getProfile: () => {
      try { return win.currentProfile || null; } catch { return null; }
    },
    notify,
    logger
  });
  container?.value?.('memberCard', memberCard);
  bindGlobal('__RIM_MEMBER_CARD_OWNED', true);
  bindGlobal('openMemberCard', () => memberCard.open());


  const callsPlaceholder = new CallsPlaceholderController();
  container?.value?.('callsPlaceholder', callsPlaceholder);
  bindGlobal('__RIM_CALLS_PLACEHOLDER_OWNED', true);
  bindGlobal('rimCalls', () => callsPlaceholder.open());


  const shellPage = new ShellPageController({ documentRef, windowRef: win });
  shellPage.bindGlobals();
  container?.value?.('shellPage', shellPage);
  lifecycle?.add?.(() => shellPage.dispose());

  const navigationPages = new NavigationPagesController({
    openPage: (title, html) => shellPage.fullPage(title, html),
    setNavActive: which => shellPage.setNavActive(which),
    windowRef: win
  });
  container?.value?.('navigationPages', navigationPages);
  bindGlobal('__RIM_NAV_PAGES_OWNED', true);
  bindGlobal('openMorePage', () => navigationPages.openMore());
  bindGlobal('openToolsPage', () => navigationPages.openTools());


  const tabbar = new TabbarController({ documentRef, windowRef: win });
  container?.value?.('tabbar', tabbar);
  bindGlobal('__RIM_TABBAR_OWNED', true);
  tabbar.start();
  lifecycle?.add?.(() => {
    tabbar.dispose();
  });

  const sectionNav = new NavigationSectionController({
    documentRef,
    windowRef: win,
    loadChannels: async () => { await win.loadChannels?.(); },
    loadMusic: async () => { await win.loadMusic?.(); },
    logger
  });
  sectionNav.bindGlobals();
  container?.value?.('sectionNav', sectionNav);
  lifecycle?.add?.(() => sectionNav.dispose());

  const composerChrome = new ComposerChromeController({
    documentRef,
    windowRef: win,
    sendMessage: () => win.sendMessage?.(),
    notify,
    logger
  });
  composerChrome.bindGlobals();
  composerChrome.installDomHooks();
  container?.value?.('composerChrome', composerChrome);
  lifecycle?.add?.(() => composerChrome.dispose());

  const viewport = new ViewportController({ documentRef, windowRef: win, logger });
  viewport.bindGlobals();
  viewport.install();
  container?.value?.('viewport', viewport);
  lifecycle?.add?.(() => viewport.dispose());

  const connectionStatus = new ConnectionStatusController({ documentRef, windowRef: win, logger });
  connectionStatus.bind();
  container?.value?.('connectionStatus', connectionStatus);
  bindGlobal('__RIM_CONNECTION_STATUS_OWNED', true);
  bindGlobal('rimRefreshConnectionStatus', () => connectionStatus.refresh());
  lifecycle?.add?.(() => {
    connectionStatus.dispose();
  });



  const composeChat = new ComposeChatService({
    client,
    getUser,
    notify,
    reloadConversations: async () => { await win.loadConversations?.(); },
    openConversation: async id => { await win.openConversation?.(id); },
    startSecretWith: userId => win.startSecretChatWith?.(userId),
    logger
  });
  container?.value?.('composeChat', composeChat);
  bindGlobal('newDirectChat', async () => {
    const result = await composeChat.newDirect();
    if (!result.ok) notify?.(result.error?.message || 'Не удалось создать чат');
    return result;
  });

  const imperialCabinet = new ImperialCabinetController({
    notificationCount: () => {
      try { return win.IMPERIAL_FEATURES?.notificationCount || 0; } catch { return 0; }
    }
  });
  container?.value?.('imperialCabinet', imperialCabinet);
  bindGlobal('__RIM_IMPERIAL_CABINET_OWNED', true);
  bindGlobal('openImperialCabinet', () => imperialCabinet.open());
  const imperialFeatures = new ImperialFeaturesController({
    client,
    getUser,
    isImperator: () => win.isImperator?.() === true,
    showModal: (html) => win.showModal?.(html),
    notify,
    windowRef: win
  });
  // Prefer injected client from app if present later
  imperialFeatures.bindGlobals();
  container?.value?.('imperialFeatures', imperialFeatures);
  lifecycle?.add?.(() => imperialFeatures.dispose());



  const searchController = new SearchController({
    client,
    getUser,
    logger
  });
  container?.value?.('search', searchController);
  bindGlobal('__RIM_SEARCH_OWNED', true);
  bindGlobal('rimSearch', () => searchController.open());
  bindGlobal('rimSetSearchKind', (kind, button) => searchController.setKind(kind, button));
  bindGlobal('rimDoSearch', () => searchController.schedule(0));
  lifecycle?.add?.(() => {
    searchController.dispose?.();
  });

  lifecycle?.add?.(() => {
    for (const cleanup of globalCleanups.reverse()) cleanup();
  });

  logger?.info?.('composition.shellSurface.bound', {});
  return {
    sessionLifecycle,
    notificationPreferences,
    memberCard,
    callsPlaceholder,
    shellPage,
    navigationPages,
    tabbar,
    composeChat,
    imperialCabinet,
    searchController
  };
}

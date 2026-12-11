import { AuthFormController } from './auth-form-controller.js';
import { installRimMcpOAuthBridge } from './rim-mcp-oauth-bridge.js';

/**
 * Connect the tested modular auth controller to the classic HTML entrypoints.
 * The classic bootstrap has already created window.db and initializeApp before
 * this module script executes. index.html loads this small module before the
 * large app bundle so the login controls are wired without waiting for it.
 */
export function installAuthEntrypoint({
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  client = windowRef?.db,
  logger = console
} = {}) {
  if (!windowRef || !documentRef) throw new Error('RIM auth: browser window/document are unavailable.');
  if (!client?.auth) throw new Error('RIM auth: Supabase client is unavailable.');

  const mcpOAuthBridge = installRimMcpOAuthBridge({ client, windowRef, documentRef, logger });

  const controller = new AuthFormController({
    client,
    documentRef,
    windowRef,
    logger,
    onSignedIn: async user => {
      // AuthFormController already mirrors the user through
      // __RIM_SET_CURRENT_USER before invoking this callback.
      // The auth module is intentionally loaded before the large app bundle.
      // A user can submit credentials while that bundle is still downloading.
      // Wait for the explicit module-ready barrier instead of failing the first
      // sign-in and requiring the user to press the button a second time.
      const modulesReady = windowRef.__RIM_APP_MODULES_READY_PROMISE;
      if (modulesReady && typeof modulesReady.then === 'function') await modulesReady;
      if (windowRef.__RIM_APP_MODULES_READY_STATE === 'failed') {
        throw new Error(windowRef.__RIM_APP_MODULES_READY_ERROR || 'Не удалось загрузить основные модули RIM.');
      }
      if (typeof windowRef.initializeApp !== 'function') {
        throw new Error('Основной модуль RIM не зарегистрировал запуск приложения после загрузки.');
      }
      await windowRef.initializeApp();
      await windowRef.rimMaybeShowSecurityOnboarding?.();
      await mcpOAuthBridge.onAuthenticated();
    }
  });

  // bindGlobals replaces the legacy no-op Telegram shim and routes the
  // existing inline HTML handlers (signIn/signUp/recovery) to this controller.
  controller.bindGlobals();
  windowRef.__RIM_AUTH_FORM_CONTROLLER = controller;
  windowRef.__RIM_MCP_OAUTH_BRIDGE = mcpOAuthBridge;
  windowRef.__RIM_AUTH_FORM_READY = true;
  return controller;
}

function bootAuthEntrypoint() {
  try {
    installAuthEntrypoint();
    console.info('[RIM auth] Modular auth controller connected.');
  } catch (error) {
    const status = globalThis.document?.getElementById?.('authStatus');
    if (status) status.textContent = error?.message || 'Не удалось загрузить модуль авторизации RIM.';
    globalThis.window && (globalThis.window.__RIM_AUTH_FORM_READY = false);
    console.error('[RIM auth] Controller initialization failed:', error);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  bootAuthEntrypoint();
}

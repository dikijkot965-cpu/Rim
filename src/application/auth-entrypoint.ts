import { AuthFormController, type AuthClientPort } from './auth-form-controller.js';
import { installRimMcpOAuthBridge, type RimMcpOAuthBridge } from './rim-mcp-oauth-bridge.js';

export interface AuthEntrypointClient extends AuthClientPort { readonly auth: NonNullable<AuthClientPort['auth']>; }
export interface AuthEntrypointWindow extends Window {
  db?: AuthEntrypointClient;
  __RIM_APP_MODULES_READY_PROMISE?: Promise<unknown>;
  __RIM_APP_MODULES_READY_STATE?: string;
  __RIM_APP_MODULES_READY_ERROR?: string;
  initializeApp?: () => void | Promise<void>;
  rimMaybeShowSecurityOnboarding?: () => void | Promise<void>;
  __RIM_AUTH_FORM_CONTROLLER?: AuthFormController;
  __RIM_MCP_OAUTH_BRIDGE?: RimMcpOAuthBridge;
  __RIM_AUTH_FORM_READY?: boolean;
}
export interface AuthEntrypointOptions {
  readonly windowRef?: AuthEntrypointWindow;
  readonly documentRef?: Document;
  readonly client?: AuthEntrypointClient;
  readonly logger?: Console;
}

/**
 * Connect the tested modular auth controller to the classic HTML entrypoints.
 * The classic bootstrap has already created window.db and initializeApp before
 * this module script executes. index.html loads this small module before the
 * large app bundle so the login controls are wired without waiting for it.
 */
export function installAuthEntrypoint({
  windowRef = globalThis.window as AuthEntrypointWindow,
  documentRef = globalThis.document,
  client = windowRef?.db,
  logger = console
}: AuthEntrypointOptions = {}): AuthFormController {
  if (!windowRef || !documentRef) throw new Error('RIM auth: browser window/document are unavailable.');
  if (!client?.auth) throw new Error('RIM auth: Supabase client is unavailable.');
  const mcpOAuthBridge = installRimMcpOAuthBridge({ client, windowRef, documentRef, logger });
  const controller = new AuthFormController({
    client, documentRef, windowRef, logger,
    onSignedIn: async (_user: unknown) => {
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
  controller.bindGlobals();
  windowRef.__RIM_AUTH_FORM_CONTROLLER = controller;
  windowRef.__RIM_MCP_OAUTH_BRIDGE = mcpOAuthBridge;
  windowRef.__RIM_AUTH_FORM_READY = true;
  return controller;
}

function bootAuthEntrypoint(): void {
  try {
    installAuthEntrypoint();
    console.info('[RIM auth] Modular auth controller connected.');
  } catch (error: unknown) {
    const status = globalThis.document?.getElementById?.('authStatus');
    if (status) status.textContent = error instanceof Error ? error.message : 'Не удалось загрузить модуль авторизации RIM.';
    if (globalThis.window) (globalThis.window as AuthEntrypointWindow).__RIM_AUTH_FORM_READY = false;
    console.error('[RIM auth] Controller initialization failed:', error);
  }
}
if (typeof window !== 'undefined' && typeof document !== 'undefined') bootAuthEntrypoint();

import { AuthFormController } from "./auth-form-controller.js";
import { installRimMcpOAuthBridge } from "./rim-mcp-oauth-bridge.js";
function installAuthEntrypoint({
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  client = windowRef?.db,
  logger = console
} = {}) {
  if (!windowRef || !documentRef) throw new Error("RIM auth: browser window/document are unavailable.");
  if (!client?.auth) throw new Error("RIM auth: Supabase client is unavailable.");
  const mcpOAuthBridge = installRimMcpOAuthBridge({ client, windowRef, documentRef, logger });
  const controller = new AuthFormController({
    client,
    documentRef,
    windowRef,
    logger,
    onSignedIn: async (_user) => {
      const modulesReady = windowRef.__RIM_APP_MODULES_READY_PROMISE;
      if (modulesReady && typeof modulesReady.then === "function") await modulesReady;
      if (windowRef.__RIM_APP_MODULES_READY_STATE === "failed") {
        throw new Error(windowRef.__RIM_APP_MODULES_READY_ERROR || "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043E\u0441\u043D\u043E\u0432\u043D\u044B\u0435 \u043C\u043E\u0434\u0443\u043B\u0438 RIM.");
      }
      if (typeof windowRef.initializeApp !== "function") {
        throw new Error("\u041E\u0441\u043D\u043E\u0432\u043D\u043E\u0439 \u043C\u043E\u0434\u0443\u043B\u044C RIM \u043D\u0435 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043B \u0437\u0430\u043F\u0443\u0441\u043A \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044F \u043F\u043E\u0441\u043B\u0435 \u0437\u0430\u0433\u0440\u0443\u0437\u043A\u0438.");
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
function bootAuthEntrypoint() {
  try {
    installAuthEntrypoint();
    console.info("[RIM auth] Modular auth controller connected.");
  } catch (error) {
    const status = globalThis.document?.getElementById?.("authStatus");
    if (status) status.textContent = error instanceof Error ? error.message : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044C \u043C\u043E\u0434\u0443\u043B\u044C \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 RIM.";
    if (globalThis.window) globalThis.window.__RIM_AUTH_FORM_READY = false;
    console.error("[RIM auth] Controller initialization failed:", error);
  }
}
if (typeof window !== "undefined" && typeof document !== "undefined") bootAuthEntrypoint();
export {
  installAuthEntrypoint
};

const STORAGE_KEY = "rim.mcp.oauth.request.v1";
const DECISION_URL = "https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp/oauth/authorize/decision";
const RESOURCE_URL = "https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp";
const CLIENT_ID_PATTERN = /^rim_client_[A-Za-z0-9_-]{40,64}$/;
const ALLOWED_SCOPES = /* @__PURE__ */ new Set(["studio:read", "studio:write", "studio:render"]);
const LABELS = {
  "studio:read": ["\u0427\u0442\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u043E\u0432", "\u041F\u0440\u043E\u0441\u043C\u043E\u0442\u0440 \u043F\u0440\u043E\u0435\u043A\u0442\u043E\u0432, \u0441\u0446\u0435\u043D, \u043F\u0435\u0440\u0441\u043E\u043D\u0430\u0436\u0435\u0439 \u0438 \u0441\u0442\u0430\u0442\u0443\u0441\u0430 \u044D\u043A\u0441\u043F\u043E\u0440\u0442\u0430."],
  "studio:write": ["\u0418\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u043E\u0432", "\u0421\u043E\u0437\u0434\u0430\u043D\u0438\u0435 \u0438 \u0438\u0437\u043C\u0435\u043D\u0435\u043D\u0438\u0435 \u043F\u0440\u043E\u0435\u043A\u0442\u043E\u0432, \u043E\u0431\u044A\u0435\u043A\u0442\u043E\u0432, \u0441\u043B\u043E\u0451\u0432 \u0438 \u0430\u043D\u0438\u043C\u0430\u0446\u0438\u0438."],
  "studio:render": ["\u0420\u0435\u043D\u0434\u0435\u0440\u0438\u043D\u0433", "\u0417\u0430\u043F\u0443\u0441\u043A \u0438 \u043E\u0442\u043C\u0435\u043D\u0430 MP4-\u0440\u0435\u043D\u0434\u0435\u0440\u0430."]
};
function validateRequest(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441 \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u044F MCP.");
  }
  const request = parsed;
  const clientId = request.client_id;
  const redirectUri = request.redirect_uri;
  const codeChallenge = request.code_challenge;
  const challengeMethod = request.code_challenge_method;
  const resource = request.resource;
  if (typeof clientId !== "string" || !clientId) throw new Error("\u0412 \u0437\u0430\u043F\u0440\u043E\u0441\u0435 MCP \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440: client_id");
  if (typeof redirectUri !== "string" || !redirectUri) throw new Error("\u0412 \u0437\u0430\u043F\u0440\u043E\u0441\u0435 MCP \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440: redirect_uri");
  if (typeof codeChallenge !== "string" || !codeChallenge) throw new Error("\u0412 \u0437\u0430\u043F\u0440\u043E\u0441\u0435 MCP \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440: code_challenge");
  if (typeof challengeMethod !== "string" || !challengeMethod) throw new Error("\u0412 \u0437\u0430\u043F\u0440\u043E\u0441\u0435 MCP \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440: code_challenge_method");
  if (typeof resource !== "string" || !resource) throw new Error("\u0412 \u0437\u0430\u043F\u0440\u043E\u0441\u0435 MCP \u043E\u0442\u0441\u0443\u0442\u0441\u0442\u0432\u0443\u0435\u0442 \u043E\u0431\u044F\u0437\u0430\u0442\u0435\u043B\u044C\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440: resource");
  if (!CLIENT_ID_PATTERN.test(clientId)) throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0438\u0434\u0435\u043D\u0442\u0438\u0444\u0438\u043A\u0430\u0442\u043E\u0440 MCP-\u043A\u043B\u0438\u0435\u043D\u0442\u0430.");
  if (challengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
    throw new Error("\u0417\u0430\u043F\u0440\u043E\u0441 MCP \u043D\u0435 \u043F\u0440\u043E\u0448\u0451\u043B \u043F\u0440\u043E\u0432\u0435\u0440\u043A\u0443 PKCE S256.");
  }
  if (typeof request.state !== "string" || !request.state.trim() || request.state.length > 512) {
    throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440 OAuth state.");
  }
  if (resource !== RESOURCE_URL) throw new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u043E\u0442\u043D\u043E\u0441\u0438\u0442\u0441\u044F \u043A \u0434\u0440\u0443\u0433\u043E\u043C\u0443 MCP-\u0440\u0435\u0441\u0443\u0440\u0441\u0443.");
  if (redirectUri.length > 2048) throw new Error("OAuth redirect URI \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0434\u043B\u0438\u043D\u043D\u044B\u0439.");
  let redirect;
  try {
    redirect = new URL(redirectUri);
  } catch {
    throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 OAuth redirect URI.");
  }
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname);
  if (redirect.username || redirect.password || redirect.hash || !(redirect.protocol === "https:" || redirect.protocol === "http:" && localHost)) {
    throw new Error("OAuth redirect URI \u0434\u043E\u043B\u0436\u0435\u043D \u0438\u0441\u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u044C HTTPS \u0438\u043B\u0438 localhost HTTP.");
  }
  if (request.client_name !== void 0 && (typeof request.client_name !== "string" || request.client_name.length > 120)) {
    throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u043E\u0435 \u0438\u043C\u044F MCP-\u043A\u043B\u0438\u0435\u043D\u0442\u0430.");
  }
  if (request.scope !== void 0 && typeof request.scope !== "string") throw new Error("\u041D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0435 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u044F MCP.");
  const rawScope = request.scope === void 0 ? "studio:read" : request.scope;
  const scopes = rawScope.split(/\\s+/).filter(Boolean);
  if (!scopes.length || scopes.some((scope) => !ALLOWED_SCOPES.has(scope))) {
    throw new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u0441\u043E\u0434\u0435\u0440\u0436\u0438\u0442 \u043D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0435 \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u044F RIM Studio.");
  }
  request.scope = [...new Set(scopes)].join(" ");
  return request;
}
function validateAuthorizationRedirect(value, request) {
  let destination;
  let expected;
  try {
    destination = new URL(value);
    expected = new URL(request.redirect_uri);
  } catch {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441 \u043F\u0435\u0440\u0435\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F.");
  }
  const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname);
  if (destination.username || destination.password || destination.hash || !(destination.protocol === "https:" || destination.protocol === "http:" && localHost)) {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u044B\u0439 \u0430\u0434\u0440\u0435\u0441 \u043F\u0435\u0440\u0435\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F.");
  }
  if (destination.origin !== expected.origin || destination.pathname !== expected.pathname) {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u0430\u0434\u0440\u0435\u0441, \u043D\u0435 \u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0449\u0438\u0439 \u0441 \u0437\u0430\u043F\u0440\u043E\u0441\u043E\u043C MCP.");
  }
  for (const [key, value2] of expected.searchParams) {
    if (!destination.searchParams.getAll(key).includes(value2)) {
      throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0438\u0437\u043C\u0435\u043D\u0438\u043B \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0438\u0441\u0445\u043E\u0434\u043D\u043E\u0433\u043E \u0430\u0434\u0440\u0435\u0441\u0430 \u043F\u0435\u0440\u0435\u043D\u0430\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u0438\u044F.");
    }
  }
  const states = destination.searchParams.getAll("state");
  const codes = destination.searchParams.getAll("code");
  const errors = destination.searchParams.getAll("error");
  const hasCode = codes.length === 1 && Boolean(codes[0]);
  const hasError = errors.length === 1 && Boolean(errors[0]);
  if (states.length !== 1 || states[0] !== request.state) {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u0441\u043E\u0432\u043F\u0430\u0434\u0430\u044E\u0449\u0438\u0439 OAuth state.");
  }
  if (codes.length > 0 && !hasCode || errors.length > 0 && !hasError || hasCode === hasError) {
    throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043F\u043E\u043B\u043D\u044B\u0439 \u0438\u043B\u0438 \u043D\u0435\u043E\u0434\u043D\u043E\u0437\u043D\u0430\u0447\u043D\u044B\u0439 OAuth-\u043E\u0442\u0432\u0435\u0442.");
  }
  return destination.href;
}
function decodeRequest(value, windowRef) {
  const normalized = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = windowRef.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return validateRequest(JSON.parse(new TextDecoder().decode(bytes)));
}
function element(documentRef, tag, text, className) {
  const node = documentRef.createElement(tag);
  if (text !== void 0) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function installRimMcpOAuthBridge({
  client,
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  fetchRef = null,
  logger = console
} = {}) {
  const auth = client?.auth;
  if (!auth || !windowRef || !documentRef) return { active: false, onAuthenticated: async () => false, destroy() {
  } };
  const authClient = auth;
  let request = null;
  let overlay = null;
  let submitting = false;
  let storage = null;
  try {
    storage = windowRef.sessionStorage || null;
  } catch (error) {
    logger?.warn?.("[RIM MCP] Session storage is unavailable; keeping the request in memory.", error);
  }
  const currentUrl = new URL(windowRef.location.href);
  const incoming = currentUrl.searchParams.get("rim_mcp_oauth");
  if (incoming) {
    try {
      request = decodeRequest(incoming, windowRef);
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify(request));
      } catch (error) {
        logger?.warn?.("[RIM MCP] Could not persist the request; keeping it in memory.", error);
      }
      currentUrl.searchParams.delete("rim_mcp_oauth");
      try {
        windowRef.history?.replaceState?.({}, documentRef.title, currentUrl.pathname + currentUrl.search + currentUrl.hash);
      } catch (error) {
        logger?.warn?.("[RIM MCP] Could not clean the handoff URL.", error);
      }
    } catch (error) {
      logger?.warn?.("[RIM MCP] Invalid authorization request", error);
      request = null;
      try {
        storage?.removeItem(STORAGE_KEY);
      } catch (storageError) {
        logger?.warn?.("[RIM MCP] Could not clear invalid persisted request.", storageError);
      }
    }
  }
  if (!request && storage?.getItem) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) request = validateRequest(JSON.parse(raw));
    } catch (error) {
      try {
        storage?.removeItem(STORAGE_KEY);
      } catch (storageError) {
        logger?.warn?.("[RIM MCP] Could not clear an invalid persisted request.", storageError);
      }
      logger?.warn?.("[RIM MCP] Could not restore a persisted authorization request.", error);
      request = null;
    }
  }
  if (!request) return { active: false, onAuthenticated: async () => false, destroy() {
  } };
  const fetcher = typeof fetchRef === "function" ? fetchRef : typeof windowRef.fetch === "function" ? windowRef.fetch.bind(windowRef) : globalThis.fetch?.bind(globalThis);
  function close() {
    overlay?.remove?.();
    overlay = null;
  }
  async function decide(session, approve, approvedScopes) {
    if (submitting) return;
    submitting = true;
    const buttons = overlay?.querySelectorAll?.("button") || [];
    buttons.forEach((button) => {
      button.disabled = true;
    });
    const status = overlay?.querySelector("[data-rim-mcp-status]");
    if (status) status.textContent = approve ? "\u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u043C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435\u2026" : "\u041E\u0442\u043F\u0440\u0430\u0432\u043B\u044F\u0435\u043C \u043E\u0442\u043A\u0430\u0437\u2026";
    try {
      const activeRequest = request;
      if (!activeRequest) throw new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 MCP \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u0430\u043A\u0442\u0438\u0432\u0435\u043D.");
      if (!session?.access_token) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F RIM \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430. \u0412\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0437\u0430\u043D\u043E\u0432\u043E.");
      if (!fetcher) throw new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0441\u0435\u0442\u0435\u0432\u044B\u0435 \u0437\u0430\u043F\u0440\u043E\u0441\u044B.");
      const response = await fetcher(DECISION_URL, {
        method: "POST",
        headers: {
          authorization: "Bearer " + session.access_token,
          "content-type": "application/json",
          accept: "application/json"
        },
        body: JSON.stringify({
          ...activeRequest,
          approve,
          approved_scope: approve ? approvedScopes.join(" ") : ""
        }),
        cache: "no-store",
        credentials: "omit"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.redirectUrl !== "string") {
        const message = typeof data.error_description === "string" ? data.error_description : typeof data.error === "string" ? data.error : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u0437\u0430\u0432\u0435\u0440\u0448\u0438\u0442\u044C \u043F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 RIM Studio.";
        throw new Error(message);
      }
      const safeRedirectUrl = validateAuthorizationRedirect(data.redirectUrl, activeRequest);
      try {
        storage?.removeItem(STORAGE_KEY);
      } catch (error) {
        logger?.warn?.("[RIM MCP] Could not clear the completed request.", error);
      }
      request = null;
      windowRef.location.assign(safeRedirectUrl);
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : String(error);
      buttons.forEach((button) => {
        button.disabled = false;
      });
      submitting = false;
    }
  }
  function showConsent(session) {
    if (!request || overlay || !session) return;
    overlay = element(documentRef, "div", void 0, "rim-mcp-oauth-overlay");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "rim-mcp-oauth-title");
    const style = element(documentRef, "style");
    style.textContent = ".rim-mcp-oauth-overlay{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:18px;background:rgba(3,8,18,.82);backdrop-filter:blur(8px);font:16px/1.5 system-ui,sans-serif;color:#eef3ff}.rim-mcp-oauth-card{width:min(560px,100%);max-height:min(90vh,760px);overflow:auto;padding:26px;border:1px solid #394967;border-radius:20px;background:#111b2b;box-shadow:0 24px 80px #000b}.rim-mcp-oauth-card h2{margin:0 0 8px;font-size:24px}.rim-mcp-oauth-muted{color:#aab8cf}.rim-mcp-oauth-item{display:flex;gap:12px;padding:13px 0;border-bottom:1px solid #2a3850}.rim-mcp-oauth-item input{width:19px;height:19px;flex:none;margin-top:3px;accent-color:#7488ff}.rim-mcp-oauth-actions{display:flex;gap:10px;margin-top:20px}.rim-mcp-oauth-actions button{flex:1;padding:13px;border:0;border-radius:10px;background:#7185f6;color:white;font:inherit;font-weight:700}.rim-mcp-oauth-actions button[data-deny]{background:#29384f;border:1px solid #43536c}.rim-mcp-oauth-actions button:disabled{opacity:.55}.rim-mcp-oauth-status{min-height:24px;color:#ffb4b4;margin-top:12px}";
    const card = element(documentRef, "section", void 0, "rim-mcp-oauth-card");
    const title = element(documentRef, "h2", "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0435\u043D\u0438\u0435 RIM Studio", "");
    title.id = "rim-mcp-oauth-title";
    card.append(title);
    card.append(element(documentRef, "p", "\u0412\u044B \u0432\u043E\u0448\u043B\u0438 \u0447\u0435\u0440\u0435\u0437 RIM Auth. \u041F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u043A\u0430\u043A\u0438\u0435 \u0434\u0435\u0439\u0441\u0442\u0432\u0438\u044F \u0440\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C \u044D\u0442\u043E\u043C\u0443 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u044E.", "rim-mcp-oauth-muted"));
    const clientName = element(documentRef, "p", "\u041F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435: " + String(request.client_name || "Grok / MCP-\u043A\u043B\u0438\u0435\u043D\u0442"), "rim-mcp-oauth-muted");
    card.append(clientName);
    const callback = new URL(request.redirect_uri);
    card.append(element(documentRef, "p", "\u0410\u0434\u0440\u0435\u0441 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u0430 \u043A\u043E\u0434\u0430: " + callback.host + callback.pathname, "rim-mcp-oauth-muted"));
    const list = element(documentRef, "div");
    const requested = request.scope.split(/\s+/).filter(Boolean);
    const checkboxes = [];
    for (const scope of requested) {
      const row = element(documentRef, "label", void 0, "rim-mcp-oauth-item");
      const checkbox = element(documentRef, "input");
      checkbox.type = "checkbox";
      checkbox.checked = true;
      checkbox.value = scope;
      const copy = element(documentRef, "span");
      copy.append(element(documentRef, "strong", LABELS[scope]?.[0] || scope));
      copy.append(element(documentRef, "small", LABELS[scope]?.[1] || "", "rim-mcp-oauth-muted"));
      row.append(checkbox, copy);
      list.append(row);
      checkboxes.push(checkbox);
    }
    card.append(list);
    const status = element(documentRef, "p", "", "rim-mcp-oauth-status");
    status.setAttribute("data-rim-mcp-status", "true");
    card.append(status);
    const actions = element(documentRef, "div", void 0, "rim-mcp-oauth-actions");
    const approve = element(documentRef, "button", "\u0420\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C");
    const deny = element(documentRef, "button", "\u041E\u0442\u043A\u0430\u0437\u0430\u0442\u044C");
    deny.setAttribute("data-deny", "true");
    approve.addEventListener("click", () => {
      const selected = checkboxes.filter((input) => input.checked).map((input) => input.value);
      if (!selected.length) {
        status.textContent = "\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u0445\u043E\u0442\u044F \u0431\u044B \u043E\u0434\u043D\u043E \u0440\u0430\u0437\u0440\u0435\u0448\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u043D\u0430\u0436\u043C\u0438\u0442\u0435 \xAB\u041E\u0442\u043A\u0430\u0437\u0430\u0442\u044C\xBB.";
        return;
      }
      void decide(session, true, selected);
    });
    deny.addEventListener("click", () => void decide(session, false, []));
    actions.append(approve, deny);
    card.append(actions);
    overlay.append(style, card);
    documentRef.body.append(overlay);
  }
  async function onAuthenticated(providedSession = null) {
    if (!request) return false;
    try {
      let session = providedSession;
      if (!session) {
        if (typeof authClient.getSession !== "function") return false;
        const result = await authClient.getSession();
        session = result?.data?.session || null;
      }
      if (!session?.access_token) return false;
      showConsent(session);
      return Boolean(overlay);
    } catch (error) {
      logger?.warn?.("[RIM MCP] Could not read RIM Auth session", error);
      return false;
    }
  }
  let authSubscription = null;
  try {
    const subscription = authClient.onAuthStateChange?.((_event, session) => {
      if (session?.access_token) queueMicrotask(() => {
        void onAuthenticated(session);
      });
    });
    authSubscription = subscription?.data?.subscription || null;
  } catch (error) {
    logger?.warn?.("[RIM MCP] Auth state listener failed", error);
  }
  void onAuthenticated();
  return {
    active: true,
    onAuthenticated,
    destroy() {
      close();
      authSubscription?.unsubscribe?.();
    }
  };
}
export {
  installRimMcpOAuthBridge
};

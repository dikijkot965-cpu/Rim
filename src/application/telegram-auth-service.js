const STORAGE_KEY = "rim.telegram.oidc.v1";
const TELEGRAM_CLIENT_ID = "9041438103";
const AUTHORIZATION_ENDPOINT = "https://oauth.telegram.org/auth";
const EDGE_FUNCTION = "telegram-auth";
const RIM_PUBLIC_APP_URL = "https://dikijkot965-cpu.github.io/Rim/";
function normalizeAppUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    let path = url.pathname || "/";
    if (!path.endsWith("/") && !/\.html?$/i.test(path)) path += "/";
    return url.origin + path;
  } catch {
    return "";
  }
}
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomToken(cryptoRef, size = 32) {
  const bytes = new Uint8Array(size);
  cryptoRef.getRandomValues(bytes);
  return base64Url(bytes);
}
async function sha256Base64Url(value, cryptoRef) {
  const digest = await cryptoRef.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
class TelegramAuthService {
  client;
  window;
  fetch;
  clientId;
  publicAppUrl;
  processing;
  constructor({
    client,
    windowRef = globalThis.window,
    fetchRef = null,
    clientId = TELEGRAM_CLIENT_ID,
    publicAppUrl = null
  } = {}) {
    this.client = client;
    this.window = windowRef;
    this.fetch = typeof fetchRef === "function" ? fetchRef : typeof windowRef?.fetch === "function" ? windowRef.fetch.bind(windowRef) : typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null;
    this.clientId = String(clientId);
    this.publicAppUrl = publicAppUrl;
    this.processing = false;
  }
  #redirectUri() {
    const override = normalizeAppUrl(this.publicAppUrl || this.window?.__RIM_PUBLIC_APP_URL);
    if (override) return override;
    try {
      const meta = this.window?.document?.querySelector?.('meta[name="rim-public-url"]')?.getAttribute?.("content");
      const fromMeta = normalizeAppUrl(meta);
      if (fromMeta) return fromMeta;
    } catch {
    }
    try {
      const host = String(this.window?.location?.hostname || "");
      if (host === "dikijkot965-cpu.github.io" || host.endsWith(".github.io")) {
        return normalizeAppUrl(RIM_PUBLIC_APP_URL);
      }
    } catch {
    }
    const location = this.window?.location;
    if (!location?.origin) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043E\u043F\u0440\u0435\u0434\u0435\u043B\u0438\u0442\u044C \u0430\u0434\u0440\u0435\u0441 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u0430 Telegram.");
    const path = location.pathname && location.pathname !== "/" ? location.pathname : "/";
    return normalizeAppUrl(location.origin + path) || location.origin + "/";
  }
  #storage() {
    const storage = this.window?.sessionStorage;
    if (!storage?.getItem || !storage?.setItem || !storage?.removeItem) {
      throw new Error("\u0414\u043B\u044F \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0433\u043E \u0432\u0445\u043E\u0434\u0430 \u0447\u0435\u0440\u0435\u0437 Telegram \u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044F sessionStorage.");
    }
    return storage;
  }
  async start({ mode = "login" } = {}) {
    const intent = mode === "link" ? "link" : "login";
    if (intent === "link") {
      const sessionResult = await this.client?.auth?.getSession?.();
      if (sessionResult?.error || !sessionResult?.data?.session?.access_token) {
        throw new Error("\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u0432\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u0441\u0443\u0449\u0435\u0441\u0442\u0432\u0443\u044E\u0449\u0438\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 RIM, \u0437\u0430\u0442\u0435\u043C \u043F\u0440\u0438\u0432\u044F\u0436\u0438\u0442\u0435 Telegram \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u0445.");
      }
    }
    if (!this.client?.auth || !this.fetch) throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
    const cryptoRef = this.window?.crypto || globalThis.crypto;
    if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) {
      throw new Error("\u0411\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u0435\u0442 \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u0443\u044E \u043A\u0440\u0438\u043F\u0442\u043E\u0433\u0440\u0430\u0444\u0438\u044E. \u041E\u0442\u043A\u0440\u043E\u0439\u0442\u0435 RIM \u043F\u043E HTTPS.");
    }
    const state = randomToken(cryptoRef);
    const nonce = randomToken(cryptoRef);
    const verifier = randomToken(cryptoRef, 48);
    const challenge = await sha256Base64Url(verifier, cryptoRef);
    const redirectUri = this.#redirectUri();
    this.#storage().setItem(STORAGE_KEY, JSON.stringify({
      state,
      nonce,
      verifier,
      redirectUri,
      createdAt: Date.now(),
      mode: intent
    }));
    const url = new URL(AUTHORIZATION_ENDPOINT);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      prompt: "login",
      scope: "openid profile",
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256"
    }).toString();
    if (!this.window?.location) throw new Error("\u041E\u043A\u043D\u043E \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u043D\u0435\u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E.");
    this.window.location.assign(url.toString());
    return { ok: true };
  }
  async handleCallback() {
    if (!this.window?.location?.href) return { handled: false };
    const url = new URL(this.window.location.href);
    const captured = this.window.__RIM_TELEGRAM_OIDC_CALLBACK || null;
    const code = captured?.code ?? url.searchParams.get("code");
    const state = captured?.state ?? url.searchParams.get("state");
    const providerError = captured?.error ?? url.searchParams.get("error");
    if (!code && !state && !providerError) return { handled: false };
    try {
      this.window.__RIM_TELEGRAM_CALLBACK_SEEN = true;
    } catch {
    }
    if (this.processing) return { handled: true, ok: false };
    this.processing = true;
    try {
      const storage = this.#storage();
      const raw = storage.getItem(STORAGE_KEY);
      storage.removeItem(STORAGE_KEY);
      const cleanUrl = new URL(this.#redirectUri());
      for (const [key, value] of url.searchParams.entries()) {
        if (!["code", "state", "error", "error_description", "scope"].includes(key)) {
          cleanUrl.searchParams.append(key, value);
        }
      }
      this.window.history?.replaceState?.({}, "", cleanUrl.toString());
      if (providerError) {
        const description = captured?.error_description ?? url.searchParams.get("error_description");
        throw new Error(description ? "Telegram \u043E\u0442\u043A\u043B\u043E\u043D\u0438\u043B \u0432\u0445\u043E\u0434: " + description.slice(0, 180) : "\u0412\u0445\u043E\u0434 \u0447\u0435\u0440\u0435\u0437 Telegram \u043E\u0442\u043C\u0435\u043D\u0451\u043D \u0438\u043B\u0438 \u043E\u0442\u043A\u043B\u043E\u043D\u0451\u043D.");
      }
      if (!raw) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u0432\u0445\u043E\u0434\u0430 Telegram \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430. \u041D\u0430\u0447\u043D\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0437\u0430\u043D\u043E\u0432\u043E.");
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F \u0432\u0445\u043E\u0434\u0430 Telegram \u043F\u043E\u0432\u0440\u0435\u0436\u0434\u0435\u043D\u0430. \u041D\u0430\u0447\u043D\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0437\u0430\u043D\u043E\u0432\u043E.");
      const pending = parsed;
      if (!state || typeof pending.state !== "string" || state !== pending.state) {
        throw new Error("\u041F\u0440\u043E\u0432\u0435\u0440\u043A\u0430 state \u043D\u0435 \u043F\u0440\u043E\u0439\u0434\u0435\u043D\u0430. \u0412\u043E\u0437\u043C\u043E\u0436\u043D\u0430 \u043F\u043E\u0434\u043C\u0435\u043D\u0430 \u0437\u0430\u043F\u0440\u043E\u0441\u0430.");
      }
      if (typeof pending.verifier !== "string" || pending.verifier.length < 43 || pending.verifier.length > 128 || typeof pending.nonce !== "string" || pending.nonce.length < 16) {
        throw new Error("\u041F\u0430\u0440\u0430\u043C\u0435\u0442\u0440\u044B \u0431\u0435\u0437\u043E\u043F\u0430\u0441\u043D\u043E\u0433\u043E \u0432\u0445\u043E\u0434\u0430 Telegram \u043F\u043E\u0432\u0440\u0435\u0436\u0434\u0435\u043D\u044B. \u041D\u0430\u0447\u043D\u0438\u0442\u0435 \u0437\u0430\u043D\u043E\u0432\u043E.");
      }
      const now = Date.now();
      if (typeof pending.createdAt !== "number" || !Number.isFinite(pending.createdAt) || pending.createdAt > now + 6e4 || now - pending.createdAt > 10 * 60 * 1e3) {
        throw new Error("\u0417\u0430\u043F\u0440\u043E\u0441 \u0432\u0445\u043E\u0434\u0430 Telegram \u0443\u0441\u0442\u0430\u0440\u0435\u043B. \u041D\u0430\u0447\u043D\u0438\u0442\u0435 \u0437\u0430\u043D\u043E\u0432\u043E.");
      }
      if (typeof pending.redirectUri !== "string" || pending.redirectUri !== this.#redirectUri()) {
        throw new Error("\u0410\u0434\u0440\u0435\u0441 \u0432\u043E\u0437\u0432\u0440\u0430\u0442\u0430 \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F. \u041D\u0430\u0447\u043D\u0438\u0442\u0435 \u0432\u0445\u043E\u0434 \u0437\u0430\u043D\u043E\u0432\u043E.");
      }
      const intent = pending.mode === "link" ? "link" : "login";
      const supabaseUrl = String(this.client?.supabaseUrl || "").replace(/\/$/, "");
      const publishableKey = this.client?.rest?.headers?.apikey || this.client?.headers?.apikey || this.window.RIM_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey) {
        throw new Error("\u041D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430 \u043A\u043E\u043D\u0444\u0438\u0433\u0443\u0440\u0430\u0446\u0438\u044F Supabase \u0434\u043B\u044F Telegram Auth.");
      }
      const requestHeaders = {
        "Content-Type": "application/json",
        apikey: publishableKey
      };
      let existingSession = null;
      if (intent === "link") {
        const sessionResult = await this.client?.auth?.getSession?.();
        existingSession = sessionResult?.data?.session || null;
        if (sessionResult?.error || !existingSession?.access_token || !existingSession?.user) {
          throw new Error("\u0421\u0435\u0441\u0441\u0438\u044F RIM \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u0430. \u0412\u043E\u0439\u0434\u0438\u0442\u0435 \u0432 \u043D\u0443\u0436\u043D\u044B\u0439 \u0430\u043A\u043A\u0430\u0443\u043D\u0442 \u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u0443.");
        }
        requestHeaders.authorization = "Bearer " + existingSession.access_token;
      }
      if (!this.fetch) throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
      const response = await this.fetch(supabaseUrl + "/functions/v1/" + EDGE_FUNCTION, {
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify({
          code,
          code_verifier: pending.verifier,
          nonce: pending.nonce,
          redirect_uri: pending.redirectUri,
          mode: intent
        })
      });
      const rawPayload = await response.json().catch(() => ({}));
      const payload = isRecord(rawPayload) ? rawPayload : {};
      if (!response.ok) {
        const message = typeof payload.message === "string" ? payload.message : typeof payload.error_description === "string" ? payload.error_description : "\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u044C \u0430\u043A\u043A\u0430\u0443\u043D\u0442 Telegram.";
        throw new Error(message);
      }
      if (intent === "link") {
        if (payload.linked !== true || !existingSession?.user) {
          throw new Error("\u0421\u0435\u0440\u0432\u0435\u0440 \u043D\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043B \u043F\u0440\u0438\u0432\u044F\u0437\u043A\u0443 Telegram.");
        }
        return { handled: true, ok: true, linked: true, user: existingSession.user };
      }
      const tokenHash = typeof payload.token_hash === "string" ? payload.token_hash : "";
      if (!tokenHash || tokenHash.length > 4096) throw new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043F\u043E\u043B\u0443\u0447\u0438\u0442\u044C \u0441\u0435\u0441\u0441\u0438\u044E Telegram.");
      const verifyOtp = this.client?.auth?.verifyOtp;
      if (!verifyOtp || !this.client?.auth) throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0430\u0432\u0442\u043E\u0440\u0438\u0437\u0430\u0446\u0438\u0438 \u043D\u0435 \u0433\u043E\u0442\u043E\u0432.");
      const { data, error } = await verifyOtp.call(this.client.auth, { token_hash: tokenHash, type: "magiclink" });
      if (error) throw error;
      if (!data?.user || !data?.session) throw new Error("Supabase \u043D\u0435 \u0432\u044B\u0434\u0430\u043B \u0434\u0435\u0439\u0441\u0442\u0432\u0443\u044E\u0449\u0443\u044E \u0441\u0435\u0441\u0441\u0438\u044E.");
      try {
        this.window.__RIM_TELEGRAM_CALLBACK_RESULT = "session-established";
      } catch {
      }
      return { handled: true, ok: true, user: data.user };
    } catch (error) {
      try {
        if (this.window) this.window.__RIM_TELEGRAM_CALLBACK_RESULT = "failed";
      } catch {
      }
      const callbackError = error instanceof Error ? error : new Error(String(error));
      return { handled: true, ok: false, error: callbackError };
    } finally {
      this.processing = false;
    }
  }
}
const TELEGRAM_AUTH_STORAGE_KEY = STORAGE_KEY;
export {
  RIM_PUBLIC_APP_URL,
  TELEGRAM_AUTH_STORAGE_KEY,
  TelegramAuthService
};

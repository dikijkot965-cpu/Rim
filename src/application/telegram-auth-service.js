const STORAGE_KEY = 'rim.telegram.oidc.v1';
const TELEGRAM_CLIENT_ID = '9041438103';
const AUTHORIZATION_ENDPOINT = 'https://oauth.telegram.org/auth';
const EDGE_FUNCTION = 'telegram-auth';

/** Canonical production URL (GitHub Pages). Must match Telegram Bot OIDC redirect + Supabase secret TELEGRAM_REDIRECT_URI. */
export const RIM_PUBLIC_APP_URL = 'https://dikijkot965-cpu.github.io/Rim/';

function normalizeAppUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    let path = url.pathname || '/';
    if (!path.endsWith('/') && !/\.html?$/i.test(path)) path += '/';
    return `${url.origin}${path}`;
  } catch {
    return '';
  }
}

function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomToken(cryptoRef, size = 32) {
  const bytes = new Uint8Array(size);
  cryptoRef.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Base64Url(value, cryptoRef) {
  const digest = await cryptoRef.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

export class TelegramAuthService {
  constructor({ client, windowRef = globalThis.window, fetchRef = null, clientId = TELEGRAM_CLIENT_ID, publicAppUrl = null } = {}) {
    this.client = client;
    this.window = windowRef;
    // Window.fetch is a Web IDL method and must retain its Window receiver.
    // Explicitly injected test/custom fetch implementations remain untouched.
    this.fetch = typeof fetchRef === 'function'
      ? fetchRef
      : typeof windowRef?.fetch === 'function'
        ? windowRef.fetch.bind(windowRef)
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : null;
    this.clientId = String(clientId);
    this.publicAppUrl = publicAppUrl;
    this.processing = false;
  }

  #redirectUri() {
    const override = normalizeAppUrl(this.publicAppUrl || this.window?.__RIM_PUBLIC_APP_URL);
    if (override) return override;

    try {
      const meta = this.window?.document?.querySelector?.('meta[name="rim-public-url"]')?.getAttribute?.('content');
      const fromMeta = normalizeAppUrl(meta);
      if (fromMeta) return fromMeta;
    } catch { /* ignore */ }

    try {
      const host = String(this.window?.location?.hostname || '');
      if (host === 'dikijkot965-cpu.github.io' || host.endsWith('.github.io')) {
        return normalizeAppUrl(RIM_PUBLIC_APP_URL);
      }
    } catch { /* ignore */ }

    const location = this.window?.location;
    if (!location?.origin) throw new Error('Не удалось определить адрес возврата Telegram.');
    const path = location.pathname && location.pathname !== '/' ? location.pathname : '/';
    return normalizeAppUrl(`${location.origin}${path}`) || `${location.origin}/`;
  }

  #storage() {
    const storage = this.window?.sessionStorage;
    if (!storage?.getItem || !storage?.setItem) throw new Error('Для безопасного входа через Telegram требуется sessionStorage.');
    return storage;
  }

  async start({ mode = 'login' } = {}) {
    const intent = mode === 'link' ? 'link' : 'login';
    if (intent === 'link') {
      const { data, error } = await this.client?.auth?.getSession?.() || {};
      if (error || !data?.session?.access_token) throw new Error('Сначала войдите в существующий аккаунт RIM, затем привяжите Telegram в настройках.');
    }
    if (!this.client?.auth || !this.fetch) throw new Error('Сервис авторизации не готов.');
    const cryptoRef = this.window?.crypto || globalThis.crypto;
    if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) throw new Error('Браузер не поддерживает безопасную криптографию. Откройте RIM по HTTPS.');

    const state = randomToken(cryptoRef);
    const nonce = randomToken(cryptoRef);
    const verifier = randomToken(cryptoRef, 48);
    const challenge = await sha256Base64Url(verifier, cryptoRef);
    const redirectUri = this.#redirectUri();
    this.#storage().setItem(STORAGE_KEY, JSON.stringify({ state, nonce, verifier, redirectUri, createdAt: Date.now(), mode: intent }));

    const url = new URL(AUTHORIZATION_ENDPOINT);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      prompt: 'login',
      scope: 'openid profile',
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256'
    }).toString();
    this.window.location.assign(url.toString());
    return { ok: true };
  }

  async handleCallback() {
    const url = new URL(this.window.location.href);
    // index.html captures and removes OIDC parameters before Supabase client
    // initialization. Prefer that immutable capture, then fall back to the URL
    // for non-standard deployments that do not install the capture shim.
    const captured = this.window.__RIM_TELEGRAM_OIDC_CALLBACK || null;
    const code = captured?.code ?? url.searchParams.get('code');
    const state = captured?.state ?? url.searchParams.get('state');
    const providerError = captured?.error ?? url.searchParams.get('error');
    if (!code && !state && !providerError) return { handled: false };
    try { this.window.__RIM_TELEGRAM_CALLBACK_SEEN = true; } catch { /* diagnostics only */ }
    if (this.processing) return { handled: true, ok: false };
    this.processing = true;

    try {
      // Consume the one-time verifier before URL cleanup. Cleanup is best-effort:
      // a History API exception must never leave the service's processing lock set.
      const storage = this.#storage();
      const raw = storage.getItem(STORAGE_KEY);
      storage.removeItem(STORAGE_KEY);

      const cleanUrl = new URL(this.#redirectUri());
      for (const [key, value] of url.searchParams.entries()) {
        if (!['code', 'state', 'error', 'error_description', 'scope'].includes(key)) {
          cleanUrl.searchParams.append(key, value);
        }
      }
      this.window.history?.replaceState?.({}, '', cleanUrl.toString());
      if (providerError) {
        const description = captured?.error_description ?? url.searchParams.get('error_description');
        throw new Error(description ? `Telegram отклонил вход: ${description.slice(0, 180)}` : 'Вход через Telegram отменён или отклонён.');
      }
      if (!raw) throw new Error('Сессия входа Telegram не найдена. Начните вход заново.');
      const pending = JSON.parse(raw);
      if (!pending || typeof pending !== 'object' || Array.isArray(pending)) throw new Error('Сессия входа Telegram повреждена. Начните вход заново.');
      if (!state || typeof pending.state !== 'string' || state !== pending.state) throw new Error('Проверка state не пройдена. Возможна подмена запроса.');
      if (typeof pending.verifier !== 'string' || pending.verifier.length < 43 || pending.verifier.length > 128
        || typeof pending.nonce !== 'string' || pending.nonce.length < 16) {
        throw new Error('Параметры безопасного входа Telegram повреждены. Начните заново.');
      }
      const now = Date.now();
      if (typeof pending.createdAt !== 'number' || !Number.isFinite(pending.createdAt)
        || pending.createdAt > now + 60_000 || now - pending.createdAt > 10 * 60 * 1000) {
        throw new Error('Запрос входа Telegram устарел. Начните заново.');
      }
      if (typeof pending.redirectUri !== 'string' || pending.redirectUri !== this.#redirectUri()) throw new Error('Адрес возврата изменился. Начните заново.');

      const supabaseUrl = String(this.client.supabaseUrl || '').replace(/\/$/, '');
      const publishableKey = this.client.rest?.headers?.apikey || this.client.headers?.apikey || this.window.RIM_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey) throw new Error('Не найдена конфигурация Supabase для Telegram Auth.');

      const requestHeaders = { 'Content-Type': 'application/json', apikey: publishableKey };
      let existingSession = null;
      if (pending.mode === 'link') {
        const sessionResult = await this.client.auth.getSession();
        existingSession = sessionResult?.data?.session || null;
        if (sessionResult?.error || !existingSession?.access_token || !existingSession?.user) {
          throw new Error('Сессия RIM не найдена. Войдите в нужный аккаунт и повторите привязку.');
        }
        requestHeaders.authorization = `Bearer ${existingSession.access_token}`;
      }
      if (!this.fetch) throw new Error('Сервис авторизации не готов.');
      const response = await this.fetch(`${supabaseUrl}/functions/v1/${EDGE_FUNCTION}`, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify({
          code,
          code_verifier: pending.verifier,
          nonce: pending.nonce,
          redirect_uri: pending.redirectUri,
          mode: pending.mode === 'link' ? 'link' : 'login'
        })
      });
      const rawPayload = await response.json().catch(() => ({}));
      const payload = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {};
      if (!response.ok) {
        const message = typeof payload.message === 'string'
          ? payload.message
          : typeof payload.error_description === 'string'
            ? payload.error_description
            : 'Не удалось подтвердить аккаунт Telegram.';
        throw new Error(message);
      }
      if (pending.mode === 'link') {
        if (payload.linked !== true || !existingSession?.user) throw new Error('Сервер не подтвердил привязку Telegram.');
        return { handled: true, ok: true, linked: true, user: existingSession.user };
      }
      if (typeof payload.token_hash !== 'string' || !payload.token_hash || payload.token_hash.length > 4096) throw new Error('Не удалось получить сессию Telegram.');

      const { data, error } = await this.client.auth.verifyOtp({ token_hash: payload.token_hash, type: 'magiclink' });
      if (error) throw error;
      if (!data?.user || !data?.session) throw new Error('Supabase не выдал действующую сессию.');
      try { this.window.__RIM_TELEGRAM_CALLBACK_RESULT = 'session-established'; } catch { /* diagnostics only */ }
      return { handled: true, ok: true, user: data.user };
    } catch (error) {
      try { this.window.__RIM_TELEGRAM_CALLBACK_RESULT = 'failed'; } catch { /* diagnostics only */ }
      const callbackError = error instanceof Error ? error : new Error(String(error));
      return { handled: true, ok: false, error: callbackError };
    } finally {
      this.processing = false;
    }
  }
}

export const TELEGRAM_AUTH_STORAGE_KEY = STORAGE_KEY;

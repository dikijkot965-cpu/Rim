const STORAGE_KEY = 'rim.telegram.oidc.v1';
const TELEGRAM_CLIENT_ID = '9041438103';
const AUTHORIZATION_ENDPOINT = 'https://oauth.telegram.org/auth';
const EDGE_FUNCTION = 'telegram-auth';

/** Canonical production URL (GitHub Pages). Must match Telegram Bot OIDC redirect + Supabase secret TELEGRAM_REDIRECT_URI. */
export const RIM_PUBLIC_APP_URL = 'https://dikijkot965-cpu.github.io/Rim/';

type TelegramAuthMode = 'login' | 'link';
export type TelegramUser = { readonly id: string; readonly email?: string | null };
export type TelegramCallbackResult =
  | { readonly handled: false }
  | { readonly handled: true; readonly ok: false; readonly error?: Error }
  | { readonly handled: true; readonly ok: true; readonly user: TelegramUser; readonly linked?: true };
type TelegramSession = { readonly access_token?: string; readonly user?: TelegramUser | null };
type TelegramSessionResult = {
  readonly data?: { readonly session?: TelegramSession | null } | null;
  readonly error?: unknown;
};
type TelegramVerifyResult = {
  readonly data?: { readonly user?: TelegramUser | null; readonly session?: unknown } | null;
  readonly error?: unknown;
};
type TelegramAuthClient = {
  readonly auth?: {
    getSession?: () => Promise<TelegramSessionResult>;
    verifyOtp?: (input: { token_hash: string; type: 'magiclink' }) => Promise<TelegramVerifyResult>;
  };
  readonly supabaseUrl?: string;
  readonly rest?: { readonly headers?: Record<string, string | undefined> };
  readonly headers?: { readonly apikey?: string };
};
type TelegramFetchResponse = { readonly ok: boolean; json(): Promise<unknown> };
type TelegramFetch = (url: string, options: {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
}) => Promise<TelegramFetchResponse>;
type PendingTelegramAuth = {
  readonly state: string;
  readonly nonce: string;
  readonly verifier: string;
  readonly redirectUri: string;
  readonly createdAt: number;
  readonly mode: TelegramAuthMode;
};

declare global {
  interface Window {
    __RIM_PUBLIC_APP_URL?: string;
    __RIM_TELEGRAM_OIDC_CALLBACK?: {
      code?: string | null;
      state?: string | null;
      error?: string | null;
      error_description?: string | null;
    } | null;
    __RIM_TELEGRAM_CALLBACK_SEEN?: boolean;
    __RIM_TELEGRAM_CALLBACK_RESULT?: string;
    RIM_SUPABASE_PUBLISHABLE_KEY?: string;
  }
}

export interface TelegramAuthServiceOptions {
  readonly client?: TelegramAuthClient | null;
  readonly windowRef?: Window;
  readonly fetchRef?: TelegramFetch | null;
  readonly clientId?: string | number;
  readonly publicAppUrl?: string | null;
}

function normalizeAppUrl(value: unknown): string {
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

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomToken(cryptoRef: Crypto, size = 32): string {
  const bytes = new Uint8Array(size);
  cryptoRef.getRandomValues(bytes);
  return base64Url(bytes);
}

async function sha256Base64Url(value: string, cryptoRef: Crypto): Promise<string> {
  const digest = await cryptoRef.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return base64Url(new Uint8Array(digest));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export class TelegramAuthService {
  readonly client: TelegramAuthClient | null | undefined;
  readonly window: Window | undefined;
  readonly fetch: TelegramFetch | null;
  readonly clientId: string;
  readonly publicAppUrl: string | null;
  processing: boolean;

  constructor({
    client,
    windowRef = globalThis.window,
    fetchRef = null,
    clientId = TELEGRAM_CLIENT_ID,
    publicAppUrl = null
  }: TelegramAuthServiceOptions = {}) {
    this.client = client;
    this.window = windowRef;
    // Window.fetch is a Web IDL method and must retain its Window receiver.
    // Explicitly injected test/custom fetch implementations remain untouched.
    this.fetch = typeof fetchRef === 'function'
      ? fetchRef
      : typeof windowRef?.fetch === 'function'
        ? windowRef.fetch.bind(windowRef) as TelegramFetch
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis) as TelegramFetch
          : null;
    this.clientId = String(clientId);
    this.publicAppUrl = publicAppUrl;
    this.processing = false;
  }

  #redirectUri(): string {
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

  #storage(): Storage {
    const storage = this.window?.sessionStorage;
    if (!storage?.getItem || !storage?.setItem || !storage?.removeItem) {
      throw new Error('Для безопасного входа через Telegram требуется sessionStorage.');
    }
    return storage;
  }

  async start({ mode = 'login' }: { mode?: TelegramAuthMode } = {}): Promise<{ ok: true }> {
    const intent = mode === 'link' ? 'link' : 'login';
    if (intent === 'link') {
      const sessionResult = await this.client?.auth?.getSession?.();
      if (sessionResult?.error || !sessionResult?.data?.session?.access_token) {
        throw new Error('Сначала войдите в существующий аккаунт RIM, затем привяжите Telegram в настройках.');
      }
    }
    if (!this.client?.auth || !this.fetch) throw new Error('Сервис авторизации не готов.');
    const cryptoRef = this.window?.crypto || globalThis.crypto;
    if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) {
      throw new Error('Браузер не поддерживает безопасную криптографию. Откройте RIM по HTTPS.');
    }

    const state = randomToken(cryptoRef);
    const nonce = randomToken(cryptoRef);
    const verifier = randomToken(cryptoRef, 48);
    const challenge = await sha256Base64Url(verifier, cryptoRef);
    const redirectUri = this.#redirectUri();
    this.#storage().setItem(STORAGE_KEY, JSON.stringify({
      state, nonce, verifier, redirectUri, createdAt: Date.now(), mode: intent
    }));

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
    if (!this.window?.location) throw new Error('Окно авторизации недоступно.');
    this.window.location.assign(url.toString());
    return { ok: true };
  }

  async handleCallback(): Promise<TelegramCallbackResult> {
    if (!this.window?.location?.href) return { handled: false as const };
    const url = new URL(this.window.location.href);
    // index.html captures and removes OIDC parameters before Supabase client
    // initialization. Prefer that immutable capture, then fall back to the URL
    // for non-standard deployments that do not install the capture shim.
    const captured = this.window.__RIM_TELEGRAM_OIDC_CALLBACK || null;
    const code = captured?.code ?? url.searchParams.get('code');
    const state = captured?.state ?? url.searchParams.get('state');
    const providerError = captured?.error ?? url.searchParams.get('error');
    if (!code && !state && !providerError) return { handled: false as const };
    try { this.window.__RIM_TELEGRAM_CALLBACK_SEEN = true; } catch { /* diagnostics only */ }
    if (this.processing) return { handled: true as const, ok: false as const };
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
        throw new Error(description
          ? `Telegram отклонил вход: ${description.slice(0, 180)}`
          : 'Вход через Telegram отменён или отклонён.');
      }
      if (!raw) throw new Error('Сессия входа Telegram не найдена. Начните вход заново.');
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) throw new Error('Сессия входа Telegram повреждена. Начните вход заново.');
      const pending = parsed as unknown as PendingTelegramAuth;
      if (!state || typeof pending.state !== 'string' || state !== pending.state) {
        throw new Error('Проверка state не пройдена. Возможна подмена запроса.');
      }
      if (typeof pending.verifier !== 'string' || pending.verifier.length < 43 || pending.verifier.length > 128
        || typeof pending.nonce !== 'string' || pending.nonce.length < 16) {
        throw new Error('Параметры безопасного входа Telegram повреждены. Начните заново.');
      }
      const now = Date.now();
      if (typeof pending.createdAt !== 'number' || !Number.isFinite(pending.createdAt)
        || pending.createdAt > now + 60_000 || now - pending.createdAt > 10 * 60 * 1000) {
        throw new Error('Запрос входа Telegram устарел. Начните заново.');
      }
      if (typeof pending.redirectUri !== 'string' || pending.redirectUri !== this.#redirectUri()) {
        throw new Error('Адрес возврата изменился. Начните вход заново.');
      }

      const intent: TelegramAuthMode = pending.mode === 'link' ? 'link' : 'login';
      const supabaseUrl = String(this.client?.supabaseUrl || '').replace(/\/$/, '');
      const publishableKey = this.client?.rest?.headers?.apikey
        || this.client?.headers?.apikey
        || this.window.RIM_SUPABASE_PUBLISHABLE_KEY;
      if (!supabaseUrl || !publishableKey) {
        throw new Error('Не найдена конфигурация Supabase для Telegram Auth.');
      }

      const requestHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        apikey: publishableKey
      };
      let existingSession: TelegramSession | null = null;
      if (intent === 'link') {
        const sessionResult = await this.client?.auth?.getSession?.();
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
          mode: intent
        })
      });
      const rawPayload = await response.json().catch(() => ({}));
      const payload = isRecord(rawPayload) ? rawPayload : {};
      if (!response.ok) {
        const message = typeof payload.message === 'string'
          ? payload.message
          : typeof payload.error_description === 'string'
            ? payload.error_description
            : 'Не удалось подтвердить аккаунт Telegram.';
        throw new Error(message);
      }
      if (intent === 'link') {
        if (payload.linked !== true || !existingSession?.user) {
          throw new Error('Сервер не подтвердил привязку Telegram.');
        }
        return { handled: true as const, ok: true as const, linked: true as const, user: existingSession.user };
      }
      const tokenHash = typeof payload.token_hash === 'string' ? payload.token_hash : '';
      if (!tokenHash || tokenHash.length > 4096) throw new Error('Не удалось получить сессию Telegram.');
      const verifyOtp = this.client?.auth?.verifyOtp;
      if (!verifyOtp || !this.client?.auth) throw new Error('Сервис авторизации не готов.');
      const { data, error } = await verifyOtp.call(this.client.auth, { token_hash: tokenHash, type: 'magiclink' });
      if (error) throw error;
      if (!data?.user || !data?.session) throw new Error('Supabase не выдал действующую сессию.');
      try { this.window.__RIM_TELEGRAM_CALLBACK_RESULT = 'session-established'; } catch { /* diagnostics only */ }
      return { handled: true as const, ok: true as const, user: data.user };
    } catch (error: unknown) {
      try { if (this.window) this.window.__RIM_TELEGRAM_CALLBACK_RESULT = 'failed'; } catch { /* diagnostics only */ }
      const callbackError = error instanceof Error ? error : new Error(String(error));
      return { handled: true as const, ok: false as const, error: callbackError };
    } finally {
      this.processing = false;
    }
  }
}

export const TELEGRAM_AUTH_STORAGE_KEY = STORAGE_KEY;

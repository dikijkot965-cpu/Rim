type OAuthScope = 'studio:read' | 'studio:write' | 'studio:render';

interface OAuthRequest {
  client_id: string;
  client_name?: string;
  redirect_uri: string;
  state: string;
  code_challenge: string;
  code_challenge_method: 'S256';
  resource: string;
  scope: string;
  [key: string]: unknown;
}
interface OAuthSession {
  readonly access_token?: string | null;
}
interface OAuthAuth {
  getSession?: () => Promise<{ data?: { session?: OAuthSession | null } }>;
  onAuthStateChange?: (callback: (event: any, session: OAuthSession | null) => void) => {
    data?: { subscription?: { unsubscribe?: () => void } };
  };
}
interface OAuthClient {
  readonly auth: OAuthAuth | null;
}
export interface RimMcpOAuthBridge {
  readonly active: boolean;
  onAuthenticated(providedSession?: OAuthSession | null): Promise<boolean>;
  destroy(): void;
}
export interface RimMcpOAuthOptions {
  readonly client?: OAuthClient;
  readonly windowRef?: Window;
  readonly documentRef?: Document;
  readonly fetchRef?: typeof fetch | null;
  readonly logger?: Pick<Console, 'warn'>;
}

const STORAGE_KEY = 'rim.mcp.oauth.request.v1';
const DECISION_URL = 'https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp/oauth/authorize/decision';
const RESOURCE_URL = 'https://rim-studio-mcp-oauth.dikijkot965.workers.dev/mcp';
const CLIENT_ID_PATTERN = /^rim_client_[A-Za-z0-9_-]{40,64}$/;
const ALLOWED_SCOPES = new Set<OAuthScope>(['studio:read', 'studio:write', 'studio:render']);
const LABELS = {
  'studio:read': ['Чтение проектов', 'Просмотр проектов, сцен, персонажей и статуса экспорта.'],
  'studio:write': ['Изменение проектов', 'Создание и изменение проектов, объектов, слоёв и анимации.'],
  'studio:render': ['Рендеринг', 'Запуск и отмена MP4-рендера.']
};

function validateRequest(parsed: unknown): OAuthRequest {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Некорректный запрос подключения MCP.');
  }
  const request = parsed as Record<string, unknown>;
  const clientId = request.client_id;
  const redirectUri = request.redirect_uri;
  const codeChallenge = request.code_challenge;
  const challengeMethod = request.code_challenge_method;
  const resource = request.resource;
  if (typeof clientId !== 'string' || !clientId) throw new Error('В запросе MCP отсутствует обязательный параметр: client_id');
  if (typeof redirectUri !== 'string' || !redirectUri) throw new Error('В запросе MCP отсутствует обязательный параметр: redirect_uri');
  if (typeof codeChallenge !== 'string' || !codeChallenge) throw new Error('В запросе MCP отсутствует обязательный параметр: code_challenge');
  if (typeof challengeMethod !== 'string' || !challengeMethod) throw new Error('В запросе MCP отсутствует обязательный параметр: code_challenge_method');
  if (typeof resource !== 'string' || !resource) throw new Error('В запросе MCP отсутствует обязательный параметр: resource');
  if (!CLIENT_ID_PATTERN.test(clientId)) throw new Error('Некорректный идентификатор MCP-клиента.');
  if (challengeMethod !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
    throw new Error('Запрос MCP не прошёл проверку PKCE S256.');
  }
  if (typeof request.state !== 'string' || !request.state.trim() || request.state.length > 512) {
    throw new Error('Некорректный параметр OAuth state.');
  }
  if (resource !== RESOURCE_URL) throw new Error('Запрос относится к другому MCP-ресурсу.');
  if (redirectUri.length > 2048) throw new Error('OAuth redirect URI слишком длинный.');
  let redirect: URL;
  try { redirect = new URL(redirectUri); } catch { throw new Error('Некорректный OAuth redirect URI.'); }
  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (redirect.username || redirect.password || redirect.hash ||
      !(redirect.protocol === 'https:' || (redirect.protocol === 'http:' && localHost))) {
    throw new Error('OAuth redirect URI должен использовать HTTPS или localhost HTTP.');
  }
  if (request.client_name !== undefined && (typeof request.client_name !== 'string' || request.client_name.length > 120)) {
    throw new Error('Некорректное имя MCP-клиента.');
  }
  if (request.scope !== undefined && typeof request.scope !== 'string') throw new Error('Некорректные разрешения MCP.');
  const rawScope = request.scope === undefined ? 'studio:read' : request.scope as string;
  const scopes = rawScope.split(/\\s+/).filter(Boolean);
  if (!scopes.length || scopes.some(scope => !ALLOWED_SCOPES.has(scope as OAuthScope))) {
    throw new Error('Запрос содержит неизвестные разрешения RIM Studio.');
  }
  request.scope = [...new Set(scopes)].join(' ');
  return request as unknown as OAuthRequest;
}

function validateAuthorizationRedirect(value: string, request: OAuthRequest): string {
  let destination: URL;
  let expected: URL;
  try {
    destination = new URL(value);
    expected = new URL(request.redirect_uri);
  } catch {
    throw new Error('Сервер авторизации вернул некорректный адрес перенаправления.');
  }

  const localHost = ['localhost', '127.0.0.1', '[::1]'].includes(destination.hostname);
  if (destination.username || destination.password || destination.hash ||
      !(destination.protocol === 'https:' || (destination.protocol === 'http:' && localHost))) {
    throw new Error('Сервер авторизации вернул небезопасный адрес перенаправления.');
  }
  if (destination.origin !== expected.origin || destination.pathname !== expected.pathname) {
    throw new Error('Сервер авторизации вернул адрес, не совпадающий с запросом MCP.');
  }
  for (const [key, value] of expected.searchParams) {
    if (!destination.searchParams.getAll(key).includes(value)) {
      throw new Error('Сервер авторизации изменил параметры исходного адреса перенаправления.');
    }
  }
  const states = destination.searchParams.getAll('state');
  const codes = destination.searchParams.getAll('code');
  const errors = destination.searchParams.getAll('error');
  const hasCode = codes.length === 1 && Boolean(codes[0]);
  const hasError = errors.length === 1 && Boolean(errors[0]);
  if (states.length !== 1 || states[0] !== request.state) {
    throw new Error('Сервер авторизации вернул несовпадающий OAuth state.');
  }
  if ((codes.length > 0 && !hasCode) || (errors.length > 0 && !hasError) || hasCode === hasError) {
    throw new Error('Сервер авторизации вернул неполный или неоднозначный OAuth-ответ.');
  }
  return destination.href;
}

function decodeRequest(value: string, windowRef: Pick<Window, 'atob'>): OAuthRequest {
  const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  const binary = windowRef.atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return validateRequest(JSON.parse(new TextDecoder().decode(bytes)));
}

function element<K extends keyof HTMLElementTagNameMap>(
  documentRef: Document,
  tag: K,
  text?: string,
  className?: string
): HTMLElementTagNameMap[K] {
  const node = documentRef.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}


/**
 * Bridges an external MCP authorization request into the existing RIM Auth
 * session. The Supabase access token never enters a URL, query string or
 * postMessage; it is sent only in the Authorization header to the RIM MCP
 * authorization-decision endpoint.
 */
export function installRimMcpOAuthBridge({
  client,
  windowRef = globalThis.window,
  documentRef = globalThis.document,
  fetchRef = null,
  logger = console
}: RimMcpOAuthOptions = {}): RimMcpOAuthBridge {
  const auth = client?.auth;
  if (!auth || !windowRef || !documentRef) return { active: false, onAuthenticated: async () => false, destroy() {} };
  const authClient = auth as OAuthAuth;

  let request: OAuthRequest | null = null;
  let overlay: HTMLDivElement | null = null;
  let submitting = false;
  let storage: Storage | null = null;
  try { storage = windowRef.sessionStorage || null; }
  catch (error) { logger?.warn?.('[RIM MCP] Session storage is unavailable; keeping the request in memory.', error); }
  const currentUrl = new URL(windowRef.location.href);
  const incoming = currentUrl.searchParams.get('rim_mcp_oauth');

  if (incoming) {
    try {
      request = decodeRequest(incoming, windowRef);
      try { storage?.setItem(STORAGE_KEY, JSON.stringify(request)); }
      catch (error) { logger?.warn?.('[RIM MCP] Could not persist the request; keeping it in memory.', error); }
      currentUrl.searchParams.delete('rim_mcp_oauth');
      try { windowRef.history?.replaceState?.({}, documentRef.title, currentUrl.pathname + currentUrl.search + currentUrl.hash); }
      catch (error) { logger?.warn?.('[RIM MCP] Could not clean the handoff URL.', error); }
    } catch (error) {
      logger?.warn?.('[RIM MCP] Invalid authorization request', error);
      request = null;
      try { storage?.removeItem(STORAGE_KEY); } catch (storageError) {
        logger?.warn?.('[RIM MCP] Could not clear invalid persisted request.', storageError);
      }
    }
  }

  if (!request && storage?.getItem) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) request = validateRequest(JSON.parse(raw));
    } catch (error) {
      // Storage implementations may throw from both getItem and removeItem
      // (for example, in restricted browser contexts). Neither may abort boot.
      try { storage?.removeItem(STORAGE_KEY); }
      catch (storageError) {
        logger?.warn?.('[RIM MCP] Could not clear an invalid persisted request.', storageError);
      }
      logger?.warn?.('[RIM MCP] Could not restore a persisted authorization request.', error);
      request = null;
    }
  }

  if (!request) return { active: false, onAuthenticated: async () => false, destroy() {} };

  const fetcher: typeof fetch | undefined = typeof fetchRef === 'function'
    ? fetchRef
    : typeof windowRef.fetch === 'function'
      ? windowRef.fetch.bind(windowRef)
      : globalThis.fetch?.bind(globalThis);

  function close(): void {
    overlay?.remove?.();
    overlay = null;
  }

  async function decide(session: OAuthSession | null, approve: boolean, approvedScopes: string[]): Promise<void> {
    if (submitting) return;
    submitting = true;
    const buttons = overlay?.querySelectorAll?.('button') || [];
    buttons.forEach(button => { button.disabled = true; });
    const status = overlay?.querySelector<HTMLElement>('[data-rim-mcp-status]');
    if (status) status.textContent = approve ? 'Подтверждаем подключение…' : 'Отправляем отказ…';
    try {
      const activeRequest = request;
      if (!activeRequest) throw new Error('Запрос авторизации MCP больше не активен.');
      if (!session?.access_token) throw new Error('Сессия RIM не найдена. Выполните вход заново.');
      if (!fetcher) throw new Error('Браузер не поддерживает сетевые запросы.');
      const response = await fetcher(DECISION_URL, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + session.access_token,
          'content-type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({
          ...activeRequest,
          approve,
          approved_scope: approve ? approvedScopes.join(' ') : ''
        }),
        cache: 'no-store',
        credentials: 'omit'
      });
      const data = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok || typeof data.redirectUrl !== 'string') {
        const message = typeof data.error_description === 'string' ? data.error_description : typeof data.error === 'string' ? data.error : 'Не удалось завершить подключение RIM Studio.';
        throw new Error(message);
      }
      const safeRedirectUrl = validateAuthorizationRedirect(data.redirectUrl, activeRequest);
      try { storage?.removeItem(STORAGE_KEY); } catch (error) {
        logger?.warn?.('[RIM MCP] Could not clear the completed request.', error);
      }
      request = null;
      windowRef.location.assign(safeRedirectUrl);
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : String(error);
      buttons.forEach(button => { button.disabled = false; });
      submitting = false;
    }
  }

  function showConsent(session: OAuthSession): void {
    if (!request || overlay || !session) return;
    overlay = element(documentRef, 'div', undefined, 'rim-mcp-oauth-overlay');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'rim-mcp-oauth-title');
    const style = element(documentRef, 'style');
    style.textContent = '.rim-mcp-oauth-overlay{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:18px;background:rgba(3,8,18,.82);backdrop-filter:blur(8px);font:16px/1.5 system-ui,sans-serif;color:#eef3ff}.rim-mcp-oauth-card{width:min(560px,100%);max-height:min(90vh,760px);overflow:auto;padding:26px;border:1px solid #394967;border-radius:20px;background:#111b2b;box-shadow:0 24px 80px #000b}.rim-mcp-oauth-card h2{margin:0 0 8px;font-size:24px}.rim-mcp-oauth-muted{color:#aab8cf}.rim-mcp-oauth-item{display:flex;gap:12px;padding:13px 0;border-bottom:1px solid #2a3850}.rim-mcp-oauth-item input{width:19px;height:19px;flex:none;margin-top:3px;accent-color:#7488ff}.rim-mcp-oauth-actions{display:flex;gap:10px;margin-top:20px}.rim-mcp-oauth-actions button{flex:1;padding:13px;border:0;border-radius:10px;background:#7185f6;color:white;font:inherit;font-weight:700}.rim-mcp-oauth-actions button[data-deny]{background:#29384f;border:1px solid #43536c}.rim-mcp-oauth-actions button:disabled{opacity:.55}.rim-mcp-oauth-status{min-height:24px;color:#ffb4b4;margin-top:12px}';
    const card = element(documentRef, 'section', undefined, 'rim-mcp-oauth-card');
    const title = element(documentRef, 'h2', 'Подключение RIM Studio', '');
    title.id = 'rim-mcp-oauth-title';
    card.append(title);
    card.append(element(documentRef, 'p', 'Вы вошли через RIM Auth. Подтвердите, какие действия разрешить этому приложению.', 'rim-mcp-oauth-muted'));
    const clientName = element(documentRef, 'p', 'Приложение: ' + String(request.client_name || 'Grok / MCP-клиент'), 'rim-mcp-oauth-muted');
    card.append(clientName);
    // Display the actual registered callback destination so a spoofed client label
    // cannot conceal where the one-time authorization code will be delivered.
    const callback = new URL(request.redirect_uri);
    card.append(element(documentRef, 'p', 'Адрес возврата кода: ' + callback.host + callback.pathname, 'rim-mcp-oauth-muted'));
    const list = element(documentRef, 'div');
    const requested = request.scope.split(/\s+/).filter(Boolean);
    const checkboxes: HTMLInputElement[] = [];
    for (const scope of requested) {
      const row = element(documentRef, 'label', undefined, 'rim-mcp-oauth-item');
      const checkbox = element(documentRef, 'input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      checkbox.value = scope;
      const copy = element(documentRef, 'span');
      copy.append(element(documentRef, 'strong', LABELS[scope as OAuthScope]?.[0] || scope));
      copy.append(element(documentRef, 'small', LABELS[scope as OAuthScope]?.[1] || '', 'rim-mcp-oauth-muted'));
      row.append(checkbox, copy);
      list.append(row);
      checkboxes.push(checkbox);
    }
    card.append(list);
    const status = element(documentRef, 'p', '', 'rim-mcp-oauth-status');
    status.setAttribute('data-rim-mcp-status', 'true');
    card.append(status);
    const actions = element(documentRef, 'div', undefined, 'rim-mcp-oauth-actions');
    const approve = element(documentRef, 'button', 'Разрешить');
    const deny = element(documentRef, 'button', 'Отказать');
    deny.setAttribute('data-deny', 'true');
    approve.addEventListener('click', () => {
      const selected = checkboxes.filter(input => input.checked).map(input => input.value);
      if (!selected.length) {
        status.textContent = 'Выберите хотя бы одно разрешение или нажмите «Отказать».';
        return;
      }
      void decide(session, true, selected);
    });
    deny.addEventListener('click', () => void decide(session, false, []));
    actions.append(approve, deny);
    card.append(actions);
    overlay.append(style, card);
    documentRef.body.append(overlay);
  }

  async function onAuthenticated(providedSession: OAuthSession | null = null): Promise<boolean> {
    if (!request) return false;
    try {
      let session = providedSession;
      if (!session) {
        if (typeof authClient.getSession !== 'function') return false;
        const result = await authClient.getSession();
        session = result?.data?.session || null;
      }
      if (!session?.access_token) return false;
      showConsent(session);
      return Boolean(overlay);
    } catch (error) {
      logger?.warn?.('[RIM MCP] Could not read RIM Auth session', error);
      return false;
    }
  }

  let authSubscription: { unsubscribe?: () => void } | null = null;
  try {
    const subscription = authClient.onAuthStateChange?.((_event: any, session: OAuthSession | null) => {
      if (session?.access_token) queueMicrotask(() => { void onAuthenticated(session); });
    });
    authSubscription = subscription?.data?.subscription || null;
  } catch (error) {
    logger?.warn?.('[RIM MCP] Auth state listener failed', error);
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

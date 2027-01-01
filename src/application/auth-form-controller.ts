import {
  validateLoginCredentials,
  validateRegistrationCredentials,
  validateEmail
} from '../domain/auth-credentials.js';
import { Err, Ok, type Result } from '../core/result.js';
import { bindAuthStateSubscription } from '../core/auth-state-subscription.js';
import { TelegramAuthService, type TelegramCallbackResult } from './telegram-auth-service.js';
import { RecoveryCodesService } from './recovery-codes-service.js';
import type { RecoveryAuthClient, RecoveryFunctionsClient } from './recovery-codes-service-contracts.ts';

export interface AuthUser { readonly id: string; readonly email?: string | null; }
export interface AuthError { readonly message?: string; }
export interface AuthClientPort {
  readonly auth?: RecoveryAuthClient & {
    readonly signInWithPassword?: (credentials: { readonly email: string; readonly password: string }) => Promise<{ readonly data: { readonly user?: AuthUser | null; readonly session?: unknown } | null; readonly error: AuthError | null }>;
    readonly signUp?: (credentials: { readonly email: string; readonly password: string }) => Promise<{ readonly data: { readonly user?: AuthUser | null; readonly session?: unknown } | null; readonly error: AuthError | null }>;
    readonly resetPasswordForEmail?: (email: string, options?: { readonly redirectTo: string }) => Promise<{ readonly error: AuthError | null }>;
    readonly updateUser?: (attributes: { readonly password: string }) => Promise<{ readonly data: { readonly user?: AuthUser | null } | null; readonly error: AuthError | null }>;
    readonly onAuthStateChange?: (callback: (event: string, session: unknown) => void) => { readonly data?: { readonly subscription?: { unsubscribe(): unknown } | null } | null } | null;
    readonly signInWithOAuth?: (input: { readonly provider: 'google'; readonly options: { readonly redirectTo: string; readonly queryParams: { readonly access_type: 'offline'; readonly prompt: 'consent' } } }) => Promise<{ readonly data: { readonly url?: string | null } | null; readonly error: AuthError | null }>;
  };
  readonly functions?: RecoveryFunctionsClient;
}
export interface AuthLogger { warn?: (event: string, details?: Record<string, unknown>) => void; }
export interface AuthWindow extends Window {
  __RIM_SET_CURRENT_USER?: (user: AuthUser | null) => void;
  currentUser?: AuthUser | null;
  showToast?: (message: string) => void;
  showLoginForm?: () => void;
  startRegistration?: () => void;
  rimTogglePassword?: (id: string, button?: HTMLElement) => void;
  rimResetPassword?: () => Promise<unknown>;
  rimRecoverWithCode?: () => Promise<unknown>;
  rimRecoverWithPhrase?: () => Promise<unknown>;
  rimSignInWithSeedPhrase?: () => Promise<unknown>;
  signIn?: () => Promise<unknown>;
  signUp?: () => Promise<unknown>;
  signInWithGoogle?: () => Promise<unknown>;
  signInWithTelegram?: () => Promise<unknown>;
  rimLinkTelegramAccount?: () => Promise<unknown>;
  __RIM_AUTH_FORM_SIGN_IN_WITH_TELEGRAM?: () => Promise<unknown>;
  signInWithGithub?: () => unknown;
  signInWithVk?: () => unknown;
}
export interface AuthFormControllerOptions {
  readonly client?: AuthClientPort;
  readonly documentRef?: Document;
  readonly windowRef?: AuthWindow;
  readonly onSignedIn?: (user: AuthUser) => void | Promise<void>;
  readonly logger?: AuthLogger | null;
  readonly authTimeoutMs?: number;
}
export type AuthFormResult<T> = Result<T, unknown>;
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    return String((error as { readonly message?: unknown }).message ?? '');
  }
  return String(error);
}

/**
 * Owns auth form UX transitions + credential validation.
 * Network calls stay in the injected client (Supabase auth).
 */
export class AuthFormController {
  readonly client: AuthClientPort | undefined;
  readonly document: Document;
  readonly window: AuthWindow;
  readonly onSignedIn: (user: AuthUser) => void | Promise<void>;
  readonly logger: AuthLogger | null;
  readonly authTimeoutMs: number;
  mode: 'login' | 'signup' | 'recovery';
  busy: boolean;
  readonly disposeAuthStateSubscription: (() => void) | null;
  readonly telegramAuth: TelegramAuthService;
  readonly recoveryCodes: RecoveryCodesService;

  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window as AuthWindow,
    onSignedIn = async () => {},
    logger = null,
    authTimeoutMs = 30000
  }: AuthFormControllerOptions = {}) {
    this.client = client;
    this.document = documentRef;
    this.window = windowRef;
    this.onSignedIn = onSignedIn;
    this.logger = logger;
    this.authTimeoutMs = Number.isFinite(Number(authTimeoutMs)) && Number(authTimeoutMs) > 0 ? Number(authTimeoutMs) : 30000;
    this.mode = 'login';
    this.busy = false;
    this.telegramAuth = new TelegramAuthService({ client, windowRef });
    this.recoveryCodes = new RecoveryCodesService({ client });
    this.disposeAuthStateSubscription = bindAuthStateSubscription(client, event => {
      if (event === 'PASSWORD_RECOVERY') this.showPasswordRecoveryForm();
    }, logger, 'password-recovery');
  }

  #el<T extends HTMLElement = HTMLElement>(id: string): T | null {
    return (this.document.getElementById?.(id) as T | null) || null;
  }

  #setStatus(text: string): void {
    const status = this.#el('authStatus');
    if (status) status.textContent = text || '';
  }

  #setCurrentUser(user: AuthUser | null): void {
    // Keep the classic runtime's lexical state and the modular app state in sync.
    // Updating window.currentUser alone is insufficient: legacy repositories and
    // composition services read currentUser through the injected runtime state adapter.
    try { this.window.__RIM_SET_CURRENT_USER?.(user || null); } catch (error) {
      try {
        this.logger?.warn?.('auth.current_user_bridge.failed', { message: errorMessage(error) });
      } catch { /* diagnostics must not interrupt the auth state mirror */ }
    }
    this.window.currentUser = user || null;
  }

  async #withTimeout<T>(promise: PromiseLike<T> | T, timeoutMs: number, message: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        Promise.resolve(promise),
        new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  showLoginForm(): void {
    this.mode = 'login';
    const extra = this.#el('signupExtras');
    if (extra) extra.hidden = true;
    const reg = this.#el<HTMLButtonElement>('registerBtn');
    const login = this.#el<HTMLButtonElement>('loginBtn');
    const pass = this.#el<HTMLInputElement>('authPassword');
    if (reg) {
      reg.hidden = false;
      reg.textContent = 'Регистрация';
      reg.onclick = () => this.startRegistration();
    }
    if (login) {
      login.textContent = 'Войти';
      login.onclick = () => { this.signIn(); };
    }
    if (pass) {
      pass.autocomplete = 'current-password';
      pass.placeholder = 'Введите пароль';
    }
    const label = this.#el('passwordLabel');
    if (label) label.textContent = 'Пароль для входа';
    const confirm = this.#el<HTMLInputElement>('authPasswordConfirm');
    if (confirm) confirm.value = '';
    const reset = this.#el<HTMLButtonElement>('rimAuthReset');
    if (reset) reset.hidden = false;
    this.#setStatus('');
  }

  showPasswordRecoveryForm(): void {
    this.mode = 'recovery';
    const extra = this.#el('signupExtras');
    if (extra) extra.hidden = false;
    const reg = this.#el<HTMLButtonElement>('registerBtn');
    const login = this.#el<HTMLButtonElement>('loginBtn');
    const pass = this.#el<HTMLInputElement>('authPassword');
    const confirm = this.#el<HTMLInputElement>('authPasswordConfirm');
    if (reg) reg.hidden = true;
    if (pass) {
      pass.value = '';
      pass.autocomplete = 'new-password';
      pass.placeholder = 'Введите новый пароль';
    }
    if (confirm) {
      confirm.value = '';
      confirm.autocomplete = 'new-password';
    }
    const label = this.#el('passwordLabel');
    if (label) label.textContent = 'Новый пароль';
    const confirmLabel = this.document.querySelector?.('label[for="authPasswordConfirm"]');
    if (confirmLabel) confirmLabel.textContent = 'Повторите новый пароль';
    if (login) {
      login.disabled = false;
      login.textContent = 'Сохранить новый пароль';
      login.onclick = () => { void this.saveNewPassword(); };
    }
    const reset = this.#el<HTMLButtonElement>('rimAuthReset');
    if (reset) reset.hidden = true;
    this.#setStatus('Ссылка подтверждена. Установите новый пароль для аккаунта RIM.');
    pass?.focus?.();
  }

  async saveNewPassword(): Promise<AuthFormResult<AuthUser | null>> {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth?.updateUser) {
      const error = new Error('Сервис смены пароля недоступен.');
      this.#setStatus(error.message);
      return Err(error);
    }
    const parsed = validateRegistrationCredentials(
      this.#el<HTMLInputElement>('authEmail')?.value,
      this.#el<HTMLInputElement>('authPassword')?.value,
      this.#el<HTMLInputElement>('authPasswordConfirm')?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }
    this.busy = true;
    const button = this.#el<HTMLButtonElement>('loginBtn');
    if (button) button.disabled = true;
    this.#setStatus('Сохраняем новый пароль…');
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.updateUser({ password: parsed.password }),
        this.authTimeoutMs,
        'Сервис смены пароля не ответил вовремя. Повторите попытку.'
      );
      if (error) throw error;
      const user = data?.user || this.window.currentUser || null;
      if (user) {
        this.#setCurrentUser(user);
        await this.onSignedIn(user);
      }
      const password = this.#el<HTMLInputElement>('authPassword');
      const confirmation = this.#el<HTMLInputElement>('authPasswordConfirm');
      if (password) password.value = '';
      if (confirmation) confirmation.value = '';
      this.showLoginForm();
      this.#setStatus('Пароль успешно изменён. Теперь можно войти с новым паролем.');
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось сохранить новый пароль.');
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  startRegistration(): void {
    this.mode = 'signup';
    const extra = this.#el('signupExtras');
    if (extra) extra.hidden = false;
    const reg = this.#el<HTMLButtonElement>('registerBtn');
    const login = this.#el<HTMLButtonElement>('loginBtn');
    const pass = this.#el<HTMLInputElement>('authPassword');
    if (reg) {
      reg.textContent = 'Создать аккаунт';
      reg.onclick = () => { this.signUp(); };
    }
    if (login) {
      login.textContent = 'Назад ко входу';
      login.onclick = () => this.showLoginForm();
    }
    if (pass) pass.autocomplete = 'new-password';
    const label = this.#el('passwordLabel');
    if (label) label.textContent = 'Придумайте пароль для входа';
    this.#setStatus('Укажите почту, придумайте пароль и повторите его.');
    this.#el<HTMLInputElement>('authPasswordConfirm')?.focus?.();
  }

  togglePassword(id: string, button?: HTMLElement | null): void {
    const input = this.#el<HTMLInputElement>(id);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    if (button) button.textContent = input.type === 'password' ? 'Показать' : 'Скрыть';
  }

  async signIn(): Promise<AuthFormResult<AuthUser>> {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth) {
      this.#setStatus('Сервис входа пока не загрузился. Обновите страницу.');
      return Err(new Error('no client'));
    }
    const parsed = validateLoginCredentials(
      this.#el<HTMLInputElement>('authEmail')?.value,
      this.#el<HTMLInputElement>('authPassword')?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }

    this.busy = true;
    const button = this.#el<HTMLButtonElement>('loginBtn');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем данные…');
    try {
      const { data, error } = await this.#withTimeout(
        this.client!.auth!.signInWithPassword!({ email: parsed.email, password: parsed.password }),
        this.authTimeoutMs,
        `Сервис авторизации не ответил за ${Math.max(1, Math.ceil(this.authTimeoutMs / 1000))} секунд. Проверьте соединение и попробуйте ещё раз.`
      );
      if (error) {
        const m = error.message || '';
        if (/invalid login credentials/i.test(m)) {
          this.#setStatus('Почта или пароль неверны. Проверьте данные и попробуйте ещё раз.');
        } else if (/email not confirmed/i.test(m)) {
          this.#setStatus('Сначала подтвердите адрес электронной почты по ссылке из письма.');
        } else {
          this.#setStatus(m);
        }
        return Err(error);
      }
      if (!data?.user) throw new Error('Supabase не вернул пользователя после успешного входа.');
      this.#setCurrentUser(data.user);
      this.#setStatus('Вход подтверждён. Загружаем RIM…');
      await this.onSignedIn(data.user);
      this.#setStatus('Вход выполнен. Открываем RIM…');
      return Ok(data.user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось выполнить вход. Проверьте соединение и повторите попытку.');
      this.logger?.warn?.('auth.sign_in.failed', { message: errorMessage(error) });
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  async signUp(): Promise<AuthFormResult<AuthUser | null>> {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth) {
      this.#setStatus('Сервис регистрации пока не загрузился.');
      return Err(new Error('no client'));
    }
    const parsed = validateRegistrationCredentials(
      this.#el<HTMLInputElement>('authEmail')?.value,
      this.#el<HTMLInputElement>('authPassword')?.value,
      this.#el<HTMLInputElement>('authPasswordConfirm')?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }

    this.busy = true;
    const regBtn = this.#el<HTMLButtonElement>('registerBtn');
    if (regBtn) regBtn.disabled = true;
    this.#setStatus('Создаём аккаунт...');
    let createdUser: AuthUser | null = null;
    try {
      const { data, error } = await this.#withTimeout(
        this.client!.auth!.signUp!({
          email: parsed.email,
          password: parsed.password
        }),
        this.authTimeoutMs,
        `Сервис регистрации не ответил за ${Math.max(1, Math.ceil(this.authTimeoutMs / 1000))} секунд. Проверьте соединение и попробуйте ещё раз.`
      );
      if (error) {
        this.#setStatus(error.message || String(error));
        return Err(error);
      }
      createdUser = data?.user || null;
      if (data?.session) {
        if (!createdUser) throw new Error('Supabase создал сессию регистрации, но не вернул пользователя.');
        this.#setCurrentUser(createdUser);
        await this.onSignedIn(createdUser);
      } else {
        this.showLoginForm();
        this.#setStatus('Регистрация создана. Проверь почту и подтверди адрес.');
      }
      return Ok(createdUser);
    } catch (error) {
      const detail = errorMessage(error);
      this.#setStatus(createdUser
        ? `Аккаунт создан, но не удалось открыть RIM: ${detail}`
        : `Не удалось завершить регистрацию: ${detail}`);
      try {
        this.logger?.warn?.('auth.sign_up.failed', {
          accountCreated: Boolean(createdUser),
          message: detail
        });
      } catch { /* logging must not hide the registration result */ }
      return Err(error);
    } finally {
      this.busy = false;
      if (regBtn) regBtn.disabled = false;
    }
  }

  async resetPassword(): Promise<AuthFormResult<boolean>> {
    const parsed = validateEmail(this.#el<HTMLInputElement>('authEmail')?.value);
    if (!parsed.ok) {
      this.#setStatus(parsed.error.includes('действующий')
        ? 'Сначала укажите электронную почту, на которую зарегистрирован аккаунт.'
        : parsed.error);
      return Err(new Error(parsed.error));
    }
    try {
      const location = this.window.location;
      const redirectTo = location?.origin && location?.pathname
        ? new URL(location.pathname, location.origin).toString()
        : '';
      if (!redirectTo) throw new Error('Не удалось определить безопасный адрес возврата для восстановления пароля.');
      const { error } = await this.client!.auth!.resetPasswordForEmail!(parsed.email, { redirectTo });
      if (error) throw error;
      this.#setStatus('Если аккаунт с таким адресом существует, письмо для восстановления отправлено.');
      return Ok(true);
    } catch (error) {
      this.#setStatus(errorMessage(error));
      return Err(error);
    }
  }

  async signInWithSeedPhrase(): Promise<AuthFormResult<AuthUser>> {
    if (this.busy) return Err(new Error('busy'));
    const phrase = this.#el<HTMLInputElement>('rimSeedLoginPhrase')?.value || '';
    this.busy = true;
    const button = this.#el<HTMLButtonElement>('rimSeedLoginSubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем секретную фразу и подготавливаем защищённую сессию…');
    try {
      const user = await this.recoveryCodes.seedLogin(phrase);
      this.#setCurrentUser(user);
      const input = this.#el<HTMLInputElement>('rimSeedLoginPhrase');
      if (input) input.value = '';
      this.#setStatus('Вход по секретной фразе выполнен. Загружаем RIM…');
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось войти по секретной фразе.');
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  async recoverWithPhrase(): Promise<AuthFormResult<AuthUser>> {
    if (this.busy) return Err(new Error('busy'));
    const phrase = this.#el<HTMLInputElement>('rimRecoveryPhrase')?.value || '';
    this.busy = true;
    const button = this.#el<HTMLButtonElement>('rimRecoveryPhraseSubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем секретную фразу RIM…');
    try {
      const user = await this.recoveryCodes.redeemPhrase(phrase);
      const phraseInput = this.#el<HTMLInputElement>('rimRecoveryPhrase');
      if (phraseInput) phraseInput.value = '';
      this.#setCurrentUser(user);
      this.#setStatus('Доступ восстановлен. Загружаем RIM…');
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось восстановить доступ. Проверьте фразу.');
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  async recoverWithCode(): Promise<AuthFormResult<AuthUser>> {
    if (this.busy) return Err(new Error('busy'));
    const code = this.#el<HTMLInputElement>('rimRecoveryCode')?.value || '';
    this.busy = true;
    const button = this.#el<HTMLButtonElement>('rimRecoverySubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем одноразовый код восстановления…');
    try {
      const user = await this.recoveryCodes.redeem(code);
      const codeInput = this.#el<HTMLInputElement>('rimRecoveryCode');
      if (codeInput) codeInput.value = '';
      this.#setCurrentUser(user);
      this.#setStatus('Доступ восстановлен. Загружаем RIM…');
      await this.onSignedIn(user);
      return Ok(user);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось восстановить доступ. Проверьте код.');
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  async signInWithTelegram(): Promise<AuthFormResult<boolean>> {
    if (this.busy) return Err(new Error('busy'));
    this.busy = true;
    const button = this.#el<HTMLButtonElement>('telegramAuthBtn');
    if (button) button.disabled = true;
    this.#setStatus('Подготавливаем защищённый вход через Telegram…');
    try {
      await this.telegramAuth.start();
      return Ok(true);
    } catch (error) {
      this.#setStatus(errorMessage(error) || 'Не удалось начать вход через Telegram.');
      return Err(error);
    } finally {
      this.busy = false;
      if (button) button.disabled = false;
    }
  }

  async handleTelegramCallback(): Promise<AuthFormResult<AuthUser> | { readonly handled: false }> {
    const result = await this.telegramAuth.handleCallback();
    if (!result.handled) return result;
    if (!result.ok) {
      this.#setStatus(result.error?.message || 'Вход через Telegram не выполнен.');
      return Err(result.error || new Error('Telegram sign-in failed'));
    }
    this.#setCurrentUser(result.user);
    if (result.linked) {
      this.#setStatus('Telegram привязан к текущему аккаунту RIM.');
      try { this.window.dispatchEvent?.(new Event('rim:telegram-account-linked')); } catch { /* optional UI event */ }
      this.window.showToast?.('Telegram привязан к существующему аккаунту RIM.');
      return Ok(result.user);
    }
    this.#setStatus('Вход через Telegram выполнен. Загружаем RIM…');
    try {
      await this.onSignedIn(result.user);
      this.#setStatus('Вход через Telegram подтверждён. Открываем RIM…');
      return Ok(result.user);
    } catch (error) {
      this.#setStatus(`Telegram подтвердил вход, но РИМ не смог загрузить данные: ${errorMessage(error) || error}`);
      return Err(error);
    }
  }

  signInWithGithub(): AuthFormResult<never> {
    this.#setStatus('Вход через GitHub находится в разработке.');
    return Err(new Error('GitHub sign-in is not configured'));
  }

  signInWithVk(): AuthFormResult<never> {
    this.#setStatus('Вход через VK находится в разработке.');
    return Err(new Error('VK sign-in is not configured'));
  }

  /**
   * OAuth Google via Supabase. Requires provider enabled in Supabase + Google Cloud client.
   * Same flow covers first-time registration and returning sign-in.
   */
  async signInWithGoogle(): Promise<AuthFormResult<unknown>> {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth?.signInWithOAuth) {
      this.#setStatus('Сервис входа через Google пока не загрузился. Обновите страницу.');
      return Err(new Error('no client'));
    }
    this.busy = true;
    const btn = this.#el<HTMLButtonElement>('googleAuthBtn');
    if (btn) btn.disabled = true;
    this.#setStatus('Перенаправление в Google…');
    try {
      const redirectTo = `${this.window.location.origin}${this.window.location.pathname || '/'}`;
      const { data, error } = await this.client!.auth!.signInWithOAuth!({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: { access_type: 'offline', prompt: 'consent' }
        }
      });
      if (error) {
        this.#setStatus(error.message || 'Не удалось начать вход через Google.');
        return Err(error);
      }
      // A successful OAuth response without a redirect URL cannot complete login.
      if (!data?.url) throw new Error('Supabase не вернул адрес перенаправления Google OAuth.');
      this.window.location.href = data.url;
      return Ok(data);
    } catch (error) {
      this.#setStatus(errorMessage(error));
      return Err(error);
    } finally {
      this.busy = false;
      if (btn) btn.disabled = false;
    }
  }

  bindGlobals(): void {
    const win = this.window;
    win.showLoginForm = () => this.showLoginForm();
    win.startRegistration = () => this.startRegistration();
    win.rimTogglePassword = (id, button) => this.togglePassword(id, button);
    win.rimResetPassword = () => this.resetPassword();
    win.rimRecoverWithCode = () => this.recoverWithCode();
    win.rimRecoverWithPhrase = () => this.recoverWithPhrase();
    win.rimSignInWithSeedPhrase = () => this.signInWithSeedPhrase();
    win.signIn = () => this.signIn();
    win.signUp = () => this.signUp();
    win.signInWithGoogle = () => this.signInWithGoogle();
    win.signInWithTelegram = () => this.signInWithTelegram();
    win.rimLinkTelegramAccount = () => this.telegramAuth.start({ mode: 'link' });
    win.__RIM_AUTH_FORM_SIGN_IN_WITH_TELEGRAM = win.signInWithTelegram;
    win.signInWithGithub = () => this.signInWithGithub();
    win.signInWithVk = () => this.signInWithVk();
    // Callback processing is intentionally fire-and-forget during bootstrap, but
    // its rejection must never become an unhandled promise rejection.
    void this.handleTelegramCallback().catch(error => {
      this.#setStatus(error instanceof Error ? error.message : String(error));
      try {
        this.logger?.warn?.('auth.telegram_callback.unexpected_failure', {
          message: error instanceof Error ? error.message : String(error)
        });
      } catch { /* diagnostics must not hide auth bootstrap state */ }
    });
  }
}

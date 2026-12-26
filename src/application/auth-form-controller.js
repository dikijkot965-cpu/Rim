import {
  validateLoginCredentials,
  validateRegistrationCredentials,
  validateEmail
} from '../domain/auth-credentials.js';
import { Err, Ok } from '../core/result.js';
import { TelegramAuthService } from './telegram-auth-service.js';
import { RecoveryCodesService } from './recovery-codes-service.js';

function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error) return String(error.message ?? '');
  return String(error);
}

/**
 * Owns auth form UX transitions + credential validation.
 * Network calls stay in the injected client (Supabase auth).
 */
export class AuthFormController {
  constructor({
    client,
    documentRef = globalThis.document,
    windowRef = globalThis.window,
    onSignedIn = async () => {},
    logger = null,
    authTimeoutMs = 30000
  } = {}) {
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
  }

  #el(id) {
    return this.document.getElementById?.(id) || null;
  }

  #setStatus(text) {
    const status = this.#el('authStatus');
    if (status) status.textContent = text || '';
  }

  #setCurrentUser(user) {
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

  async #withTimeout(promise, timeoutMs, message) {
    let timer;
    try {
      return await Promise.race([
        Promise.resolve(promise),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), timeoutMs); })
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  showLoginForm() {
    this.mode = 'login';
    const extra = this.#el('signupExtras');
    if (extra) extra.hidden = true;
    const reg = this.#el('registerBtn');
    const login = this.#el('loginBtn');
    const pass = this.#el('authPassword');
    if (reg) {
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
    const confirm = this.#el('authPasswordConfirm');
    if (confirm) confirm.value = '';
    this.#setStatus('');
  }

  startRegistration() {
    this.mode = 'signup';
    const extra = this.#el('signupExtras');
    if (extra) extra.hidden = false;
    const reg = this.#el('registerBtn');
    const login = this.#el('loginBtn');
    const pass = this.#el('authPassword');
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
    this.#el('authPasswordConfirm')?.focus?.();
  }

  togglePassword(id, button) {
    const input = this.#el(id);
    if (!input) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    if (button) button.textContent = input.type === 'password' ? 'Показать' : 'Скрыть';
  }

  async signIn() {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth) {
      this.#setStatus('Сервис входа пока не загрузился. Обновите страницу.');
      return Err(new Error('no client'));
    }
    const parsed = validateLoginCredentials(
      this.#el('authEmail')?.value,
      this.#el('authPassword')?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }

    this.busy = true;
    const button = this.#el('loginBtn');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем данные…');
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.signInWithPassword({ email: parsed.email, password: parsed.password }),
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

  async signUp() {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth) {
      this.#setStatus('Сервис регистрации пока не загрузился.');
      return Err(new Error('no client'));
    }
    const parsed = validateRegistrationCredentials(
      this.#el('authEmail')?.value,
      this.#el('authPassword')?.value,
      this.#el('authPasswordConfirm')?.value
    );
    if (!parsed.ok) {
      this.#setStatus(parsed.error);
      return Err(new Error(parsed.error));
    }

    this.busy = true;
    const regBtn = this.#el('registerBtn');
    if (regBtn) regBtn.disabled = true;
    this.#setStatus('Создаём аккаунт...');
    let createdUser = null;
    try {
      const { data, error } = await this.#withTimeout(
        this.client.auth.signUp({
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

  async resetPassword() {
    const parsed = validateEmail(this.#el('authEmail')?.value);
    if (!parsed.ok) {
      this.#setStatus(parsed.error.includes('действующий')
        ? 'Сначала укажите электронную почту, на которую зарегистрирован аккаунт.'
        : parsed.error);
      return Err(new Error(parsed.error));
    }
    try {
      const { error } = await this.client.auth.resetPasswordForEmail(parsed.email);
      if (error) throw error;
      this.#setStatus('Если аккаунт с таким адресом существует, письмо для восстановления отправлено.');
      return Ok(true);
    } catch (error) {
      this.#setStatus(errorMessage(error));
      return Err(error);
    }
  }

  async signInWithSeedPhrase() {
    if (this.busy) return Err(new Error('busy'));
    const phrase = this.#el('rimSeedLoginPhrase')?.value || '';
    this.busy = true;
    const button = this.#el('rimSeedLoginSubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем секретную фразу и подготавливаем защищённую сессию…');
    try {
      const user = await this.recoveryCodes.seedLogin(phrase);
      this.#setCurrentUser(user);
      const input = this.#el('rimSeedLoginPhrase');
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

  async recoverWithPhrase() {
    if (this.busy) return Err(new Error('busy'));
    const phrase = this.#el('rimRecoveryPhrase')?.value || '';
    this.busy = true;
    const button = this.#el('rimRecoveryPhraseSubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем секретную фразу RIM…');
    try {
      const user = await this.recoveryCodes.redeemPhrase(phrase);
      const phraseInput = this.#el('rimRecoveryPhrase');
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

  async recoverWithCode() {
    if (this.busy) return Err(new Error('busy'));
    const code = this.#el('rimRecoveryCode')?.value || '';
    this.busy = true;
    const button = this.#el('rimRecoverySubmit');
    if (button) button.disabled = true;
    this.#setStatus('Проверяем одноразовый код восстановления…');
    try {
      const user = await this.recoveryCodes.redeem(code);
      const codeInput = this.#el('rimRecoveryCode');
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

  async signInWithTelegram() {
    if (this.busy) return Err(new Error('busy'));
    this.busy = true;
    const button = this.#el('telegramAuthBtn');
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

  async handleTelegramCallback() {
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

  signInWithGithub() {
    this.#setStatus('Вход через GitHub находится в разработке.');
    return Err(new Error('GitHub sign-in is not configured'));
  }

  signInWithVk() {
    this.#setStatus('Вход через VK находится в разработке.');
    return Err(new Error('VK sign-in is not configured'));
  }

  /**
   * OAuth Google via Supabase. Requires provider enabled in Supabase + Google Cloud client.
   * Same flow covers first-time registration and returning sign-in.
   */
  async signInWithGoogle() {
    if (this.busy) return Err(new Error('busy'));
    if (!this.client?.auth?.signInWithOAuth) {
      this.#setStatus('Сервис входа через Google пока не загрузился. Обновите страницу.');
      return Err(new Error('no client'));
    }
    this.busy = true;
    const btn = this.#el('googleAuthBtn');
    if (btn) btn.disabled = true;
    this.#setStatus('Перенаправление в Google…');
    try {
      const redirectTo = `${this.window.location.origin}${this.window.location.pathname || '/'}`;
      const { data, error } = await this.client.auth.signInWithOAuth({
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

  bindGlobals() {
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

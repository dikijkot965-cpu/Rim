import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthFormController } from '../src/application/auth-form-controller.js';

function fixture({ signInResult, onSignedIn = async () => {} } = {}) {
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    loginBtn: { disabled: false }
  };
  const mirrored = [];
  const win = {
    location: { href: 'https://dikijkot965-cpu.github.io/Rim/', origin: 'https://dikijkot965-cpu.github.io', pathname: '/Rim/', hostname: 'dikijkot965-cpu.github.io', assign() {} },
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    __RIM_SET_CURRENT_USER(user) { mirrored.push(user); }
  };
  const controller = new AuthFormController({
    client: { auth: { async signInWithPassword() { return signInResult; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: win,
    onSignedIn
  });
  return { controller, elements, mirrored, win };
}

test('email sign-in mirrors the authenticated user into the classic runtime before app initialization', async () => {
  const user = { id: 'user-123', email: 'person@example.com' };
  let initializedWith = null;
  const f = fixture({ signInResult: { data: { user }, error: null }, onSignedIn: async u => { initializedWith = u; } });
  const result = await f.controller.signIn();
  assert.equal(result.ok, true);
  assert.equal(f.win.currentUser, user);
  assert.deepEqual(f.mirrored, [user]);
  assert.equal(initializedWith, user);
  assert.equal(f.elements.loginBtn.disabled, false);
  assert.match(f.elements.authStatus.textContent, /Открываем RIM/);
});

test('email sign-in reports thrown network failures and releases the login button', async () => {
  const f = fixture({ signInResult: Promise.reject(new Error('network unavailable')) });
  const result = await f.controller.signIn();
  assert.equal(result.ok, false);
  assert.match(f.elements.authStatus.textContent, /network unavailable/);
  assert.equal(f.elements.loginBtn.disabled, false);
});


test('recovery-code sign-in mirrors the user into the legacy runtime before app initialization', async () => {
  const user = { id: 'recovered-user', email: 'person@example.com' };
  let initializedWith = null;
  const f = fixture({ signInResult: { data: { user: null }, error: null }, onSignedIn: async value => { initializedWith = value; } });
  f.elements.rimRecoveryCode = { value: 'ABCDE-FGHIJ' };
  f.controller.recoveryCodes.redeem = async () => user;

  const result = await f.controller.recoverWithCode();
  assert.equal(result.ok, true);
  assert.equal(f.win.currentUser, user);
  assert.deepEqual(f.mirrored, [user]);
  assert.equal(initializedWith, user);
  assert.match(f.elements.authStatus.textContent, /Загружаем RIM/);
});

test('registration catches thrown network failures and always releases the submit button', async () => {
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authPasswordConfirm: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    registerBtn: { disabled: false }
  };
  const warnings = [];
  const controller = new AuthFormController({
    client: { auth: { async signUp() { throw new Error('registration network unavailable'); } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: {},
    logger: { warn(event, details) { warnings.push({ event, details }); } }
  });

  const result = await controller.signUp();
  assert.equal(result.ok, false);
  assert.match(elements.authStatus.textContent, /Не удалось завершить регистрацию: registration network unavailable/);
  assert.equal(elements.registerBtn.disabled, false);
  assert.equal(controller.busy, false);
  assert.equal(warnings[0].event, 'auth.sign_up.failed');
  assert.equal(warnings[0].details.accountCreated, false);
});

test('registration distinguishes account creation from a subsequent app initialization failure', async () => {
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authPasswordConfirm: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    registerBtn: { disabled: false }
  };
  const user = { id: 'created-user', email: 'person@example.com' };
  const controller = new AuthFormController({
    client: { auth: { async signUp() { return { data: { user, session: {} }, error: null }; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: {},
    onSignedIn: async () => { throw new Error('app bootstrap unavailable'); }
  });

  const result = await controller.signUp();
  assert.equal(result.ok, false);
  assert.match(elements.authStatus.textContent, /Аккаунт создан, но не удалось открыть RIM: app bootstrap unavailable/);
  assert.equal(elements.registerBtn.disabled, false);
  assert.equal(controller.busy, false);
});

test('registration timeout releases the button and reports a retryable failure', async () => {
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authPasswordConfirm: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    registerBtn: { disabled: false }
  };
  const controller = new AuthFormController({
    client: { auth: { signUp: () => new Promise(() => {}) } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: {},
    authTimeoutMs: 5
  });

  const result = await controller.signUp();
  assert.equal(result.ok, false);
  assert.match(elements.authStatus.textContent, /Сервис регистрации не ответил/);
  assert.equal(elements.registerBtn.disabled, false);
  assert.equal(controller.busy, false);
});

test('email-confirmation registration keeps its success message after returning to login mode', async () => {
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authPasswordConfirm: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    registerBtn: { disabled: false },
    loginBtn: { disabled: false },
    signupExtras: { hidden: false }
  };
  const controller = new AuthFormController({
    client: { auth: { async signUp() { return { data: { user: { id: 'pending-user' }, session: null }, error: null }; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: {}
  });

  const result = await controller.signUp();
  assert.equal(result.ok, true);
  assert.match(elements.authStatus.textContent, /Регистрация создана\. Проверь почту и подтверди адрес/);
  assert.equal(controller.mode, 'login');
  assert.equal(elements.signupExtras.hidden, true);
});

test('redeemed recovery phrase input is cleared even if app bootstrap subsequently fails', async () => {
  const phraseInput = { value: 'placeholder-not-a-real-secret' };
  const controller = new AuthFormController({
    client: { auth: {} },
    documentRef: { getElementById(id) { return id === 'rimRecoveryPhrase' ? phraseInput : null; } },
    windowRef: {},
    onSignedIn: async () => { throw new Error('bootstrap failed'); }
  });
  controller.recoveryCodes.redeemPhrase = async () => ({ id: 'recovered-user' });
  const result = await controller.recoverWithPhrase();
  assert.equal(result.ok, false);
  assert.equal(phraseInput.value, '');
});

test('redeemed recovery code input is cleared even if app bootstrap subsequently fails', async () => {
  const codeInput = { value: 'placeholder-code' };
  const controller = new AuthFormController({
    client: { auth: {} },
    documentRef: { getElementById(id) { return id === 'rimRecoveryCode' ? codeInput : null; } },
    windowRef: {},
    onSignedIn: async () => { throw new Error('bootstrap failed'); }
  });
  controller.recoveryCodes.redeem = async () => ({ id: 'recovered-user' });
  const result = await controller.recoverWithCode();
  assert.equal(result.ok, false);
  assert.equal(codeInput.value, '');
});



test('password recovery sends a same-app redirect and handles PASSWORD_RECOVERY with a new-password form', async () => {
  let authStateHandler = null;
  let resetOptions = null;
  let updatedPassword = null;
  const user = { id: 'password-recovered-user', email: 'person@example.com' };
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: '' },
    authPasswordConfirm: { value: '' },
    authStatus: { textContent: '' },
    passwordLabel: { textContent: '' },
    signupExtras: { hidden: true },
    registerBtn: { hidden: false, textContent: '' },
    loginBtn: { disabled: false, hidden: false, textContent: '' },
    rimAuthReset: { hidden: false }
  };
  const confirmLabel = { textContent: 'Повторите пароль' };
  const windowRef = {
    location: { origin: 'https://rim.example', pathname: '/app/', href: 'https://rim.example/app/' },
    currentUser: user
  };
  const client = {
    auth: {
      onAuthStateChange(callback) {
        authStateHandler = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async resetPasswordForEmail(email, options) {
        assert.equal(email, 'person@example.com');
        resetOptions = options;
        return { error: null };
      },
      async updateUser(attributes) {
        updatedPassword = attributes.password;
        return { data: { user }, error: null };
      }
    }
  };
  let initialized = null;
  const controller = new AuthFormController({
    client,
    documentRef: {
      getElementById(id) { return elements[id] || null; },
      querySelector(selector) { return selector === 'label[for="authPasswordConfirm"]' ? confirmLabel : null; }
    },
    windowRef,
    onSignedIn: async value => { initialized = value; }
  });

  const requested = await controller.resetPassword();
  assert.equal(requested.ok, true);
  assert.deepEqual(resetOptions, { redirectTo: 'https://rim.example/app/' });
  authStateHandler('PASSWORD_RECOVERY', null);
  assert.equal(controller.mode, 'recovery');
  assert.equal(elements.signupExtras.hidden, false);
  assert.equal(elements.registerBtn.hidden, true);
  assert.equal(elements.rimAuthReset.hidden, true);
  assert.equal(elements.loginBtn.textContent, 'Сохранить новый пароль');
  assert.equal(confirmLabel.textContent, 'Повторите новый пароль');

  elements.authPassword.value = 'new-secure-password';
  elements.authPasswordConfirm.value = 'new-secure-password';
  const saved = await controller.saveNewPassword();
  assert.equal(saved.ok, true);
  assert.equal(updatedPassword, 'new-secure-password');
  assert.equal(initialized, user);
  assert.equal(elements.authPassword.value, '');
  assert.equal(elements.authPasswordConfirm.value, '');
  assert.equal(controller.mode, 'login');
  assert.equal(elements.rimAuthReset.hidden, false);
  assert.match(elements.authStatus.textContent, /Пароль успешно изменён/);
});

test('Telegram callback bootstrap rejection is contained and reported', async () => {
  const elements = { authStatus: { textContent: '' } };
  const warnings = [];
  const controller = new AuthFormController({
    client: { auth: {} },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: {},
    logger: { warn(event, details) { warnings.push({ event, details }); } }
  });
  controller.handleTelegramCallback = async () => { throw new Error('callback parser failed'); };
  controller.bindGlobals();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.authStatus.textContent, /callback parser failed/);
  assert.equal(warnings[0].event, 'auth.telegram_callback.unexpected_failure');
  assert.match(warnings[0].details.message, /callback parser failed/);
});


test('state bridge logging failure cannot prevent mirroring the authenticated user', async () => {
  const user = { id: 'bridge-failure-user', email: 'person@example.com' };
  const elements = {
    authEmail: { value: 'person@example.com' },
    authPassword: { value: 'correct-horse-battery' },
    authStatus: { textContent: '' },
    loginBtn: { disabled: false }
  };
  const win = {
    location: { origin: 'https://rim.example', pathname: '/', href: '' },
    __RIM_SET_CURRENT_USER() { throw new Error('legacy bridge unavailable'); }
  };
  const controller = new AuthFormController({
    client: { auth: { async signInWithPassword() { return { data: { user }, error: null }; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: win,
    logger: { warn() { throw new Error('logger unavailable'); } }
  });

  const result = await controller.signIn();
  assert.equal(result.ok, true);
  assert.equal(win.currentUser, user);
  assert.equal(elements.loginBtn.disabled, false);
});

test('Google OAuth rejects a successful response without a redirect URL', async () => {
  const elements = { authStatus: { textContent: '' }, googleAuthBtn: { disabled: false } };
  const win = { location: { origin: 'https://rim.example', pathname: '/', href: '' } };
  const controller = new AuthFormController({
    client: { auth: { async signInWithOAuth() { return { data: {}, error: null }; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef: win
  });

  const result = await controller.signInWithGoogle();
  assert.equal(result.ok, false);
  assert.match(elements.authStatus.textContent, /не вернул адрес перенаправления Google OAuth/);
  assert.equal(elements.googleAuthBtn.disabled, false);
  assert.equal(controller.busy, false);
  assert.equal(win.location.href, '');
});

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

import test from 'node:test';
import assert from 'node:assert/strict';
import { bindSettingsSurface } from '../src/composition/settings-surface.js';

function setup({ enabled = false } = {}) {
  const calls = {
    getUser: 0,
    createCoordinator: 0,
    initialize: 0,
    openStore: 0
  };
  const modals = [];
  const notices = [];
  const windowRef = {
    currentTheme: 'dark',
    currentLanguage: 'ru',
    addEventListener() {},
    removeEventListener() {},
    showModal(html) { modals.push(String(html)); },
    closeModal() {},
    navigator: { clipboard: { writeText: async () => {} } }
  };
  const documentRef = {
    addEventListener() {},
    removeEventListener() {},
    getElementById(id) {
      return id === 'rimE2EDeviceLinkAddress' ? { value: 'AAAAAAAAAAAAAAAAAAAAAA' } : null;
    },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  const e2eRuntime = {
    requirePrimaryDeviceLinkProof: enabled,
    createDeviceLinkTransferCoordinator() {
      calls.createCoordinator += 1;
      throw new Error('coordinator must not be created by this test');
    },
    async initialize() {
      calls.initialize += 1;
      throw new Error('runtime must not initialize by this test');
    },
    async openLinkedDeviceStore() {
      calls.openStore += 1;
      throw new Error('device store must not be opened by this test');
    }
  };

  bindSettingsSurface({
    client: {},
    getUser() {
      calls.getUser += 1;
      return { id: 'test-user' };
    },
    e2eRuntime,
    notify(message) { notices.push(String(message)); },
    documentRef,
    windowRef
  });

  return { windowRef, calls, modals, notices };
}

test('E2E device settings explain that linking is disabled until the V2 proof contract is enabled', () => {
  const { windowRef, modals } = setup();
  const result = windowRef.rimOpenE2EDeviceLinkSettings();

  assert.equal(result, false);
  assert.match(modals.at(-1), /Привязка дополнительных устройств пока закрыта/);
  assert.match(modals.at(-1), /Клиентский флаг защищённой привязки отключён/);
  assert.doesNotMatch(modals.at(-1), /Серверная миграция .*ещё не включена/);
});

test('direct begin invocation fails closed before creating a server request', async () => {
  const { windowRef, calls, notices } = setup();
  const result = await windowRef.rimBeginE2EDeviceLink();

  assert.equal(result, null);
  assert.equal(calls.getUser, 0);
  assert.equal(calls.createCoordinator, 0);
  assert.equal(calls.openStore, 0);
  assert.match(notices.at(-1), /пока закрыта/);
});

test('direct approve invocation fails closed before initializing the primary runtime', async () => {
  const { windowRef, calls, notices } = setup();
  await windowRef.rimApproveE2EDeviceLink();

  assert.equal(calls.initialize, 0);
  assert.equal(calls.createCoordinator, 0);
  assert.match(notices.at(-1), /пока закрыта/);
});

test('direct redeem invocation fails closed before reading the transfer vault or opening a device store', async () => {
  const { windowRef, calls, notices } = setup();
  await windowRef.rimRedeemE2EDeviceLink();

  assert.equal(calls.getUser, 0);
  assert.equal(calls.openStore, 0);
  assert.equal(calls.createCoordinator, 0);
  assert.match(notices.at(-1), /пока закрыта/);
});

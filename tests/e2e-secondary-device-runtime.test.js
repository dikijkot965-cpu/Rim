import test from 'node:test';
import assert from 'node:assert/strict';
import { RimSignalProtocolRuntime } from '../src/security/e2e/signal-protocol-runtime.js';

const PUBLIC_KEY = 'secondary-device-approval-public-key';

function browserEnv() {
  return {
    isSecureContext: true,
    indexedDB: { open() {} },
    crypto: { subtle: { digest: async () => new Uint8Array(32).buffer } }
  };
}

function makeRelay(directory, calls) {
  const methods = [
    'send','subscribe','subscribeRelayConnectionState','markDelivered','getDevices',
    'registerDevice','setCurrentDevice','removeDevice','provisionIdentityKey',
    'rotateIdentityKey','getIdentityKey','uploadPreKeys','fetchPreKeyBundle',
    'getPreKeyCount','getPreKeyInventory','clearStaleKemPreKeys',
    'publishPlannedPreKeys','getActiveDevices','getEcSignedPreKeyMetadata',
    'getKemLastResortPreKeyMetadata'
  ];
  const relay = Object.fromEntries(methods.map(name => [name, async (...args) => {
    calls.push([name, ...args]);
    if (name === 'getDevices') return directory;
    if (name === 'registerDevice') return 1;
    if (name === 'setCurrentDevice') return args[1];
    return true;
  }]));
  relay.getDeviceDirectory = async () => directory;
  relay.relayConnectionState = { state: 'stopped', since: Date.now() };
  return relay;
}

function makeRuntime({ deviceId = 2, publicKey = PUBLIC_KEY, localPublicKey = PUBLIC_KEY, registered = false, enabled = true, hasIdentity = true } = {}) {
  const calls = [];
  let clientConfig = null;
  let storeOptions = null;
  let closed = false;
  const directory = [{
    deviceId, status: 'active', enabled, registered,
    deviceLinkApprovalPublicKey: publicKey
  }];
  const relay = makeRelay(directory, calls);
  const vault = {
    getOrCreate: async () => ({ deviceId, publicKey: localPublicKey }),
    bindDeviceId: async slot => { calls.push(['bindDeviceId', slot]); return slot; }
  };
  const runtime = new RimSignalProtocolRuntime({
    getUser: () => ({ id: 'user-a' }),
    environment: browserEnv(),
    requirePrimaryDeviceLinkProof: true,
    deviceLinkApprovalVaultFactory: () => vault,
    getDeviceLinkClient: () => ({
      getPrimaryApprovalKey: async () => ({ publicKey: PUBLIC_KEY }),
      setPrimaryApprovalKey: async () => ({ deviceId: 1, publicKey: PUBLIC_KEY })
    }),
    relayFactory: async ({ deviceId: requested }) => {
      calls.push(['relayFactoryDeviceId', requested]);
      return relay;
    },
    importSdk: async () => ({
      createSignalProtocolClient: async config => {
        clientConfig = config;
        return {
          syncToServer: async () => { calls.push(['syncToServer', config.identity.deviceId]); directory[0].registered = true; },
          startRelaySubscription: async () => { calls.push(['startRelaySubscription']); },
          stopRelaySubscription: async () => {},
          stop: async () => {}
        };
      }
    }),
    importWebSqliteStore: async () => ({
      webSqliteStore: async options => {
        storeOptions = options;
        return {
          hasIdentityKey: async () => hasIdentity,
          close: async () => { closed = true; }
        };
      }
    }),
    importWebStore: async () => ({})
  });
  return { runtime, calls, get clientConfig() { return clientConfig; }, get storeOptions() { return storeOptions; }, get closed() { return closed; } };
}

test('runtime activates an already linked secondary device with its own store and server-bound approval key', async () => {
  const harness = makeRuntime();
  try {
    await harness.runtime.initialize();
    assert.equal(harness.clientConfig.identity.deviceId, 2);
    assert.match(harness.storeOptions.name, /-d2\.db$/);
    assert.ok(harness.calls.some(call => call[0] === 'setCurrentDevice' && call[2] === 2));
    assert.equal(harness.calls.some(call => call[0] === 'registerDevice'), false);
    assert.equal(harness.calls.some(call => call[0] === 'bindDeviceId'), false);
    assert.equal(harness.runtime.deviceId, 2);
  } finally {
    await harness.runtime.dispose();
  }
});

test('runtime refuses a secondary slot when its local approval key differs from the server directory', async () => {
  const harness = makeRuntime({ publicKey: 'different-server-key', localPublicKey: PUBLIC_KEY });
  await assert.rejects(() => harness.runtime.initialize(), /не совпадает с ключом зарегистрированного/);
  assert.equal(harness.clientConfig, null);
  assert.equal(harness.closed, true);
});

test('runtime refuses a secondary slot whose server record is disabled', async () => {
  const harness = makeRuntime({ enabled: false });
  await assert.rejects(() => harness.runtime.initialize(), /отсутствует в активном серверном каталоге/);
  assert.equal(harness.clientConfig, null);
});

test('runtime completes a newly redeemed secondary slot only after SDK sync provisions its identity and prekeys', async () => {
  const harness = makeRuntime();
  try {
    const result = await harness.runtime.startIncoming();
    assert.equal(result.protocolReady, false);
    assert.ok(harness.calls.some(call => call[0] === 'syncToServer' && call[1] === 2));
    assert.ok(harness.calls.some(call => call[0] === 'startRelaySubscription'));
    assert.equal(harness.runtime.deviceId, 2);
  } finally {
    await harness.runtime.dispose();
  }
});

test('runtime refuses to create a fresh identity in a linked slot without imported account identity', async () => {
  const harness = makeRuntime({ hasIdentity: false });
  await assert.rejects(() => harness.runtime.initialize(), /не содержит перенесённую Signal-идентичность/);
  assert.equal(harness.clientConfig, null);
});

test('runtime keeps the legacy primary database name and primary device selection', async () => {
  const harness = makeRuntime({ deviceId: 1, registered: true });
  try {
    await harness.runtime.initialize();
    assert.equal(harness.clientConfig.identity.deviceId, 1);
    assert.match(harness.storeOptions.name, /^rim-signal-[0-9a-f]{24}\.db$/);
  } finally {
    await harness.runtime.dispose();
  }
});

test('runtime reuses the encrypted secondary store opened for identity import', async () => {
  const harness = makeRuntime();
  try {
    const store = await harness.runtime.openLinkedDeviceStore(2);
    assert.equal(store, harness.runtime.preopenedDeviceStore.storage);
    await harness.runtime.initialize();
    assert.equal(harness.runtime.storage, store);
    assert.match(harness.storeOptions.name, /-d2\.db$/);
  } finally {
    await harness.runtime.dispose();
  }
});

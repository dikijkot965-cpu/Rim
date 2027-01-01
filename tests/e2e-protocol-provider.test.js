import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertE2EProtocolClient,
  assertE2EProtocolProvider,
  createOpenE2EEProtocolProvider,
  inspectE2EProtocolRelayAdapter,
  RIM_E2E_PROTOCOL_PROFILE
} from '../src/security/e2e/protocol-provider.js';

test('default provider maps the stable RIM profile to the pinned SDK policy', async () => {
  let clientConfig = null;
  let importCount = 0;
  const primaryStore = { close() {} };
  const sdk = {
    async createSignalProtocolClient(config) {
      assert.equal(this, sdk, 'provider preserves the SDK factory receiver');
      clientConfig = config;
      return {
        send() {}, syncToServer() {}, startRelaySubscription() {},
        stopRelaySubscription() {}, rotatePreKeys() {}, checkPreKeyStatus() {}
      };
    }
  };
  const provider = createOpenE2EEProtocolProvider({
    importSdk: async () => { importCount += 1; return sdk; },
    importWebSqliteStore: async () => ({ webSqliteStore: async options => ({ ...primaryStore, options }) }),
    importWebStore: async () => ({ IndexedDbSignalProtocolStore: class { async initialize() { this.initialized = true; } } }),
    importClientModule: async () => ({ bindSignalProtocolRelayLifecycle: () => () => {} })
  });

  const modules = await provider.load();
  assert.equal((await provider.load()), modules, 'provider module loading is memoized');
  assert.equal(importCount, 1);

  const storage = await provider.openPrimaryStorage(modules, { name: 'rim-test.db', encryptionAtRest: true });
  assert.equal(storage.options.name, 'rim-test.db');
  assert.equal(storage.options.encryptionAtRest, true);

  const client = await provider.createClient(modules, {
    protocolProfile: RIM_E2E_PROTOCOL_PROFILE,
    identity: { userId: 'account-a', deviceId: 1 },
    adapters: { storage }
  });
  assert.equal(typeof client.send, 'function');
  assert.equal(assertE2EProtocolClient(client), client);
  assert.deepEqual(clientConfig.protocol, { postQuantum: 'required', braid: 'required' });
  assert.deepEqual(clientConfig.identity, { userId: 'account-a', deviceId: 1 });
  assert.equal('protocolProfile' in clientConfig, false);
  assert.equal(await provider.bindLifecycle(modules, client, { currentState: 'active' }) instanceof Function, true);
});

test('provider owns fallback-store construction and account namespace metadata', async () => {
  let instance;
  class FallbackStore {
    constructor() { instance = this; }
    async initialize() { this.initialized = true; }
  }
  const provider = createOpenE2EEProtocolProvider({
    importSdk: async () => ({}),
    importWebSqliteStore: async () => ({}),
    importWebStore: async () => ({ IndexedDbSignalProtocolStore: FallbackStore }),
    importClientModule: async () => ({})
  });
  const modules = await provider.load();
  const storage = await provider.openFallbackStorage(modules, { name: 'account-hash-device-1.db' });
  assert.equal(storage, instance);
  assert.equal(storage.dbName, 'account-hash-device-1.db');
  assert.equal(storage.storeIdentity, 'account-hash-device-1.db');
  assert.equal(storage.initialized, true);
});

test('runtime rejects incomplete provider clients before starting subscriptions', () => {
  assert.throws(() => assertE2EProtocolClient({ send() {} }), /incomplete/);
});

test('runtime rejects incomplete or incompatible provider adapters', () => {
  assert.throws(() => assertE2EProtocolProvider({}), /incomplete/);
  assert.throws(() => assertE2EProtocolProvider({
    id: 'test', primaryStorageBackend: 'test', fallbackStorageBackend: 'test',
    contractVersion: 999,
    load() {}, openPrimaryStorage() {}, openFallbackStorage() {}, createClient() {},
    createGroupStateStore() {}, inspectRelayAdapter() {}, bindLifecycle() {}
  }), /contract version/);
  assert.throws(() => assertE2EProtocolProvider({
    contractVersion: 1,
    load() {}, openPrimaryStorage() {}, openFallbackStorage() {}, createClient() {},
    createGroupStateStore() {}, inspectRelayAdapter() {}, bindLifecycle() {}
  }), /primaryStorageBackend/);
});

test('provider validates the relay adapter surface before handing it to the protocol client', () => {
  const incomplete = inspectE2EProtocolRelayAdapter({ send() {}, subscribe() {} });
  assert.equal(incomplete.valid, false);
  assert.ok(incomplete.missing.includes('fetchPreKeyBundle'));
  const names = [
    'send', 'subscribe', 'subscribeRelayConnectionState', 'markDelivered',
    'getDevices', 'registerDevice', 'setCurrentDevice', 'removeDevice', 'provisionIdentityKey',
    'rotateIdentityKey', 'getIdentityKey', 'uploadPreKeys', 'fetchPreKeyBundle',
    'getPreKeyCount', 'getPreKeyInventory', 'clearStaleKemPreKeys',
    'publishPlannedPreKeys', 'getActiveDevices', 'getEcSignedPreKeyMetadata',
    'getKemLastResortPreKeyMetadata'
  ];
  const relay = Object.fromEntries(names.map(name => [name, () => {}]));
  relay.relayConnectionState = { state: 'stopped', since: 0 };
  assert.deepEqual(inspectE2EProtocolRelayAdapter(relay), { valid: true, missing: [] });
  assert.deepEqual(
    inspectE2EProtocolRelayAdapter({ ...relay, relayConnectionState: { state: 42, since: 0 } }),
    { valid: false, missing: ['relayConnectionState'] }
  );
});

test('provider does not create an SDK group-state store for incompatible storage', async () => {
  const provider = createOpenE2EEProtocolProvider({
    importSdk: async () => ({}),
    importWebSqliteStore: async () => ({}),
    importWebStore: async () => ({}),
    importClientModule: async () => ({})
  });
  const modules = await provider.load();
  assert.equal(await provider.createGroupStateStore(modules, { storage: {} }), null);
  const storage = {
    getMetadata: async () => null,
    setMetadata: async () => {},
    deleteMetadata: async () => {}
  };
  const groupStore = await provider.createGroupStateStore(modules, { storage });
  assert.equal(typeof groupStore.getGroupState, 'function');
  assert.equal(typeof groupStore.storeGroupState, 'function');
  assert.equal(typeof groupStore.deleteGroupState, 'function');
});

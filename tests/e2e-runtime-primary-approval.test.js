import test from 'node:test';
import assert from 'node:assert/strict';
import { keys } from '@open-e2ee/signal-protocol-sdk';
import { RimSignalProtocolRuntime } from '../src/security/e2e/signal-protocol-runtime.js';
import { createPrimaryApprovalKeyEnrollmentChallenge } from '../src/security/e2e/device-link-approval-vault.js';

const cryptoRef = globalThis.crypto;
const encode = bytes => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const decode = value => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized + '='.repeat((4 - normalized.length % 4) % 4)), char => char.charCodeAt(0));
};

function createRelay() {
  const methods = [
    'send','subscribe','subscribeRelayConnectionState','markDelivered','removeDevice','provisionIdentityKey',
    'rotateIdentityKey','getIdentityKey','uploadPreKeys','fetchPreKeyBundle','getPreKeyCount',
    'getPreKeyInventory','clearStaleKemPreKeys','publishPlannedPreKeys','getActiveDevices',
    'getEcSignedPreKeyMetadata','getKemLastResortPreKeyMetadata'
  ];
  return Object.assign(Object.fromEntries(methods.map(name => [name, async () => true])), {
    relayConnectionState: { state: 'stopped', since: Date.now() },
    getDevices: async () => [{ deviceId: 1, registered: true }],
    getDeviceDirectory: async () => [{ deviceId: 1, status: 'active', enabled: true, registered: true }],
    registerDevice: async () => 1,
    setCurrentDevice: (_userId, deviceId) => deviceId
  });
}

function createStorage(identity) {
  const metadata = new Map();
  return {
    metadata,
    hasIdentityKey: async () => true,
    getIdentityKey: async type => type === 'aci' ? identity : null,
    getMetadata: async key => metadata.get(key) ?? null,
    setMetadata: async (key, value) => { metadata.set(key, value); },
    close: async () => {}
  };
}

function createApprovalKeyStore() {
  const records = new Map();
  return {
    records,
    get: async userId => records.get(userId) ?? null,
    add: async record => {
      if (records.has(record.userId)) {
        const error = new Error('duplicate device key');
        error.name = 'ConstraintError';
        throw error;
      }
      records.set(record.userId, record);
    },
    bind: async (userId, deviceId) => {
      const current = records.get(userId);
      if (!current) throw new Error('missing device key');
      if (current.deviceId !== null && current.deviceId !== deviceId) {
        throw new Error('already bound to another device slot');
      }
      const next = { ...current, deviceId };
      records.set(userId, next);
      return next;
    }
  };
}

function createRuntime({ storage, identity, deviceLinkClient, approvalKeyStore, relay = createRelay(), diagnostics = null }) {
  return new RimSignalProtocolRuntime({
    getUser: () => ({ id: 'user-primary-proof' }),
    environment: { isSecureContext: true, indexedDB: {}, crypto: cryptoRef },
    relayFactory: async () => relay,
    getDeviceLinkClient: () => deviceLinkClient,
    requirePrimaryDeviceLinkProof: true,
    deviceLinkApprovalKeyStore: approvalKeyStore,
    diagnostics,
    importSdk: async () => ({ createSignalProtocolClient: async () => ({}) }),
    importWebSqliteStore: async () => ({ webSqliteStore: async () => storage })
  });
}

test('runtime enrolls a device-local primary key using the existing Signal account identity', async () => {
  const identity = await keys.generateIdentityKeyPair();
  const storage = createStorage(identity);
  let enrolled = null;
  const deviceLinkClient = {
    getPrimaryApprovalKey: async () => ({ deviceId: 1, publicKey: null }),
    setPrimaryApprovalKey: async ({ publicKey, identityProof }) => {
      const challenge = createPrimaryApprovalKeyEnrollmentChallenge('user-primary-proof', publicKey);
      const publicIdentityKey = await cryptoRef.subtle.importKey(
        'raw', decode(identity.signingKey.publicKey), { name: 'Ed25519' }, false, ['verify']
      );
      const valid = await cryptoRef.subtle.verify(
        { name: 'Ed25519' }, publicIdentityKey, decode(identityProof), challenge
      );
      assert.equal(valid, true);
      enrolled = { publicKey, identityProof };
      return { deviceId: 1, publicKey };
    }
  };
  const approvalKeyStore = createApprovalKeyStore();
  const runtime = createRuntime({ storage, identity, deviceLinkClient, approvalKeyStore });
  await runtime.initialize();
  assert.ok(enrolled?.publicKey);
  assert.equal(runtime.deviceLinkApprovalVault !== null, true);
  assert.equal((await runtime.deviceLinkApprovalVault.getOrCreate()).deviceId, 1);
  await runtime.dispose();
  assert.equal(runtime.deviceLinkApprovalVault, null);
});

test('runtime refuses to start when local approval key differs from the server primary key', async () => {
  const identity = await keys.generateIdentityKeyPair();
  const storage = createStorage(identity);
  const deviceLinkClient = {
    getPrimaryApprovalKey: async () => ({ deviceId: 1, publicKey: encode(new Uint8Array(32).fill(7)) }),
    setPrimaryApprovalKey: async () => { throw new Error('must not replace an existing key'); }
  };
  const approvalKeyStore = createApprovalKeyStore();
  const runtime = createRuntime({ storage, identity, deviceLinkClient, approvalKeyStore });
  await assert.rejects(() => runtime.initialize(), /does not own the primary E2E device key|не владеет ключом основного E2E-устройства/);
  assert.equal(runtime.client, null);
  assert.equal(runtime.storage, null);
  assert.equal(runtime.deviceLinkApprovalVault, null);
});

test('runtime refuses primary recreation when revoked or unregistered secondary rows remain', async () => {
  const identity = await keys.generateIdentityKeyPair();
  const storage = createStorage(identity);
  const relay = createRelay();
  let registrations = 0;
  relay.getDeviceDirectory = async () => [
    { deviceId: 2, status: 'revoked', enabled: false, registered: false }
  ];
  relay.registerDevice = async () => { registrations += 1; return 1; };
  const runtime = createRuntime({
    storage,
    identity,
    deviceLinkClient: {
      getPrimaryApprovalKey: async () => ({ deviceId: 1, publicKey: null }),
      setPrimaryApprovalKey: async () => { throw new Error('must not enroll a replacement primary'); }
    },
    approvalKeyStore: createApprovalKeyStore(),
    relay
  });
  await assert.rejects(
    () => runtime.initialize(),
    /основное устройство недоступно.*автоматическая регистрация основного устройства запрещена/
  );
  assert.equal(registrations, 0);
  assert.equal(runtime.client, null);
  assert.equal(runtime.deviceLinkApprovalVault, null);
});

test('runtime diagnostics identify a missing local primary identity without attempting device re-registration', async () => {
  const identity = await keys.generateIdentityKeyPair();
  const storage = createStorage(identity);
  storage.hasIdentityKey = async () => false;
  const records = [];
  const runtime = createRuntime({
    storage,
    identity,
    deviceLinkClient: {
      getPrimaryApprovalKey: async () => ({ deviceId: 1, publicKey: null }),
      setPrimaryApprovalKey: async () => { throw new Error('must not enroll without the existing Signal identity'); }
    },
    approvalKeyStore: createApprovalKeyStore(),
    diagnostics: { record: async (event, payload) => { records.push({ event, payload }); return true; } }
  });
  await assert.rejects(
    () => runtime.initialize(),
    error => error.code === 'primary_device_local_identity_missing'
  );
  const failure = records.find(item => item.payload?.code === 'initialize_failed');
  assert.equal(failure?.payload?.metadata?.errorCode, 'primary_device_local_identity_missing');
  assert.equal(runtime.client, null);
  assert.equal(runtime.storage, null);
});

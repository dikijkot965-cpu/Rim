import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { RimE2EDeviceLinkTransferCoordinator } from '../src/security/e2e/device-link-transfer-coordinator.js';
import { RimE2EDeviceLinkTransferVault } from '../src/security/e2e/device-link-transfer-vault.js';

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fakeApprovalVault(deviceId, publicKey) {
  return {
    userId: 'account-1',
    getOrCreate: async () => ({ deviceId, publicKey }),
    signApproval: async () => 'approval-signature',
    signRedeem: async () => 'redeem-proof',
    bindDeviceId: async slot => { deviceId = slot; return slot; },
    get currentDeviceId() { return deviceId; }
  };
}

function fakeStore(initialIdentity = null) {
  const metadata = new Map();
  let aci = initialIdentity;
  let pni = null;
  return {
    async getIdentityKey(type) { return type === 'aci' ? aci : pni; },
    async storeIdentityKey(identity, type) { if (type === 'aci') aci = identity; else pni = identity; },
    async getMetadata(key) { return metadata.get(key) ?? null; },
    async setMetadata(key, value) { metadata.set(key, value); },
    get aci() { return aci; },
    get pni() { return pni; }
  };
}

test('two independent RIM devices transfer the Signal account identity through the hybrid envelope', async () => {
  const primaryApprovalKey = encode(webcrypto.getRandomValues(new Uint8Array(32)));
  const secondaryApprovalKey = encode(webcrypto.getRandomValues(new Uint8Array(32)));
  const primaryVault = fakeApprovalVault(1, primaryApprovalKey);
  const secondaryVault = fakeApprovalVault(null, secondaryApprovalKey);
  const dhPrivateKey = webcrypto.getRandomValues(new Uint8Array(32));
  const signingPrivateKey = webcrypto.getRandomValues(new Uint8Array(32));
  const primaryIdentity = {
    dhKey: { publicKey: encode(x25519.getPublicKey(dhPrivateKey)), privateKey: encode(dhPrivateKey) },
    signingKey: { publicKey: encode(ed25519.getPublicKey(signingPrivateKey)), privateKey: encode(signingPrivateKey) }
  };
  const primaryStorage = fakeStore(primaryIdentity);
  const secondaryStorage = fakeStore();
  const groupMasterKey = new Uint8Array(32).fill(77);
  const importedGroupKeys = new Map();
  const primaryGroupStore = {
    listGroupReceiveRecords: async () => ['private-group-a'],
    getMasterKey: async groupId => groupId === 'private-group-a' ? new Uint8Array(groupMasterKey) : null
  };
  const secondaryGroupStore = {
    storeMasterKey: async (groupId, key) => { importedGroupKeys.set(groupId, new Uint8Array(key)); }
  };
  const records = new Map();
  const transferStore = {
    get: async id => records.get(id) ?? null,
    add: async record => { if (records.has(record.id)) throw new Error('duplicate'); records.set(record.id, record); },
    put: async record => { records.set(record.id, record); },
    delete: async id => { records.delete(id); }
  };
  const transferVault = new RimE2EDeviceLinkTransferVault({
    userId: 'account-1', cryptoRef: webcrypto, store: transferStore
  });
  let request = null;
  let state = 'pending';
  let envelope = null;
  let token = null;
  const client = {
    async begin(input) {
      request = {
        address: input.address,
        deviceId: 2,
        expiresAt: Date.now() + 5 * 60 * 1000,
        x25519PublicKey: input.x25519PublicKey,
        kemPublicKey: input.kemPublicKey,
        deviceLinkApprovalPublicKey: input.deviceLinkApprovalPublicKey,
        state: 'pending'
      };
      return { deviceId: 2, expiresAt: request.expiresAt };
    },
    async getRequest(address) {
      assert.equal(address, request.address);
      return { ...request };
    },
    async approveWithPrimaryVault(input) {
      assert.equal(input.approvalVault, primaryVault);
      envelope = input.envelope;
      token = input.linkToken;
      state = 'approved';
      return { approved: true, deviceId: 2 };
    },
    async getStatus(address) {
      assert.equal(address, request.address);
      return { deviceId: 2, state, envelope, expiresAt: request.expiresAt };
    },
    async register(input) {
      assert.equal(input.deviceId, 2);
      assert.equal(input.linkToken, token);
      assert.equal(input.envelope, envelope);
      await input.approvalVault.bindDeviceId(2);
      state = 'redeemed';
      return 2;
    }
  };

  const secondary = new RimE2EDeviceLinkTransferCoordinator({
    userId: 'account-1',
    deviceLinkClient: client,
    approvalVault: secondaryVault,
    transferVault,
    storage: null,
    groupStore: secondaryGroupStore,
    cryptoRef: webcrypto
  });
  const started = await secondary.begin();
  assert.equal(started.deviceId, 2);
  assert.equal(state, 'pending');

  const primary = new RimE2EDeviceLinkTransferCoordinator({
    userId: 'account-1',
    deviceLinkClient: client,
    approvalVault: primaryVault,
    storage: primaryStorage,
    groupStore: primaryGroupStore,
    cryptoRef: webcrypto
  });
  await primary.approve({ address: started.address });
  assert.equal(state, 'approved');
  assert.ok(envelope);

  const secondaryRedeemer = new RimE2EDeviceLinkTransferCoordinator({
    userId: 'account-1',
    deviceLinkClient: client,
    approvalVault: secondaryVault,
    transferVault,
    storage: secondaryStorage,
    groupStore: secondaryGroupStore,
    cryptoRef: webcrypto
  });
  const linked = await secondaryRedeemer.redeem({ address: started.address });
  assert.deepEqual(linked, { deviceId: 2, state: 'registered' });
  assert.deepEqual(secondaryStorage.aci, primaryIdentity);
  assert.deepEqual(importedGroupKeys.get('private-group-a'), groupMasterKey);
  assert.equal(secondaryVault.currentDeviceId, 2);
  assert.equal(state, 'redeemed');
  assert.equal(await transferVault.get(started.address), null);
});

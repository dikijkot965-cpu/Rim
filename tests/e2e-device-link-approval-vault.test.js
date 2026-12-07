import test from 'node:test';
import assert from 'node:assert/strict';
import { keys } from '@open-e2ee/signal-protocol-sdk';
import {
  RimE2EDeviceLinkApprovalVault,
  createDeviceLinkApprovalChallenge,
  createDeviceLinkRedeemChallenge,
  createPrimaryApprovalKeyEnrollmentChallenge,
  signSignalIdentityChallenge
} from '../src/security/e2e/device-link-approval-vault.js';

const cryptoRef = globalThis.crypto;
const encode = bytes => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};
const decode = value => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
};
function makeStore() {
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

test('approval vault stores a stable non-exportable device-local Ed25519 CryptoKey', async () => {
  const storage = makeStore();
  const vault = new RimE2EDeviceLinkApprovalVault({ userId: 'vault-user', store: storage, cryptoRef });
  const first = await vault.getOrCreate();
  const second = await vault.getOrCreate();
  assert.equal(first.publicKey, second.publicKey);
  assert.equal(first.deviceId, null);
  assert.equal(decode(first.publicKey).length, 32);
  assert.equal(storage.records.size, 1);
  const stored = storage.records.values().next().value;
  assert.equal(stored.privateKey.extractable, false);
  assert.equal(stored.privateKey.type, 'private');
  assert.equal('privateKeyPkcs8' in stored, false);
});

test('approval key can bind once to a slot and cannot be moved to another device', async () => {
  const vault = new RimE2EDeviceLinkApprovalVault({ userId: 'vault-user', store: makeStore(), cryptoRef });
  await vault.getOrCreate();
  assert.equal(await vault.bindDeviceId(1), 1);
  assert.equal(await vault.bindDeviceId(1), 1);
  await assert.rejects(() => vault.bindDeviceId(2), /already bound to another device slot/);
});

test('only a locally bound primary device can sign a link approval', async () => {
  const primaryStorage = makeStore();
  const primary = new RimE2EDeviceLinkApprovalVault({ userId: 'primary-user', store: primaryStorage, cryptoRef });
  const primaryKey = await primary.getOrCreate();
  await primary.bindDeviceId(1);
  const input = {
    userId: 'user-1',
    address: encode(cryptoRef.getRandomValues(new Uint8Array(16))),
    deviceId: 2,
    expiresAt: Date.now() + 10 * 60 * 1000,
    linkToken: 'one-time-token',
    envelope: 'opaque-encrypted-envelope',
    newDeviceApprovalPublicKey: encode(cryptoRef.getRandomValues(new Uint8Array(32)))
  };
  const challenge = await createDeviceLinkApprovalChallenge({ ...input, cryptoRef });
  const signature = decode(await primary.signApproval(input));
  const publicKey = await cryptoRef.subtle.importKey('raw', decode(primaryKey.publicKey), { name: 'Ed25519' }, false, ['verify']);
  assert.equal(await cryptoRef.subtle.verify({ name: 'Ed25519' }, publicKey, signature, challenge), true);

  const secondary = new RimE2EDeviceLinkApprovalVault({ userId: 'vault-user', store: makeStore(), cryptoRef });
  await secondary.getOrCreate();
  await secondary.bindDeviceId(2);
  await assert.rejects(() => secondary.signApproval(input), /Only the locally bound primary device/);
});

test('Signal identity signature can authorize one-time primary approval-key enrollment', async () => {
  const pair = await cryptoRef.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const pkcs8 = new Uint8Array(await cryptoRef.subtle.exportKey('pkcs8', pair.privateKey));
  const rawSeed = pkcs8.slice(-32);
  const publicKey = new Uint8Array(await cryptoRef.subtle.exportKey('raw', pair.publicKey));
  const challenge = createPrimaryApprovalKeyEnrollmentChallenge('user-1', encode(cryptoRef.getRandomValues(new Uint8Array(32))));
  const signature = decode(await signSignalIdentityChallenge(encode(rawSeed), challenge, cryptoRef));
  assert.equal(await cryptoRef.subtle.verify({ name: 'Ed25519' }, pair.publicKey, signature, challenge), true);
  assert.equal(publicKey.length, 32);
});

test('approval challenge binds the new device public key as well as the encrypted envelope', async () => {
  const base = {
    userId: 'user-1', address: encode(new Uint8Array(16)), deviceId: 3,
    expiresAt: Date.now() + 10 * 60 * 1000, linkToken: 'token', envelope: 'ciphertext',
    newDeviceApprovalPublicKey: encode(new Uint8Array(32)), cryptoRef
  };
  const first = await createDeviceLinkApprovalChallenge(base);
  const second = await createDeviceLinkApprovalChallenge({
    ...base, newDeviceApprovalPublicKey: encode(new Uint8Array(32).fill(1))
  });
  assert.notDeepEqual(first, second);
});

test('identity proof helper accepts the exact Ed25519 private-key representation used by Signal SDK 14.7', async () => {
  const identity = await keys.generateIdentityKeyPair();
  const challenge = createPrimaryApprovalKeyEnrollmentChallenge(
    'user-sdk-14-7',
    encode(cryptoRef.getRandomValues(new Uint8Array(32)))
  );
  const signature = decode(await signSignalIdentityChallenge(identity.signingKey.privateKey, challenge, cryptoRef));
  const publicKey = await cryptoRef.subtle.importKey(
    'raw',
    decode(identity.signingKey.publicKey),
    { name: 'Ed25519' },
    false,
    ['verify']
  );
  assert.equal(await cryptoRef.subtle.verify({ name: 'Ed25519' }, publicKey, signature, challenge), true);
});

test('approval keys are isolated by account inside the same browser store', async () => {
  const store = makeStore();
  const first = new RimE2EDeviceLinkApprovalVault({ userId: 'account-one', store, cryptoRef });
  const second = new RimE2EDeviceLinkApprovalVault({ userId: 'account-two', store, cryptoRef });
  const [a, b] = await Promise.all([first.getOrCreate(), second.getOrCreate()]);
  assert.notEqual(a.publicKey, b.publicKey);
  assert.equal(store.records.size, 2);
});

test('approval challenge cannot target the primary device slot', async () => {
  await assert.rejects(() => createDeviceLinkApprovalChallenge({
    userId: 'vault-user',
    address: encode(new Uint8Array(16)),
    deviceId: 1,
    expiresAt: Date.now() + 10 * 60 * 1000,
    linkToken: 'token',
    envelope: 'ciphertext',
    newDeviceApprovalPublicKey: encode(new Uint8Array(32)),
    cryptoRef
  }), /secondary device slot/);
});

test('concurrent tabs cannot bind one local key to conflicting device slots', async () => {
  const store = makeStore();
  const first = new RimE2EDeviceLinkApprovalVault({ userId: 'binding-race', store, cryptoRef });
  const second = new RimE2EDeviceLinkApprovalVault({ userId: 'binding-race', store, cryptoRef });
  await Promise.all([first.getOrCreate(), second.getOrCreate()]);
  const results = await Promise.allSettled([first.bindDeviceId(1), second.bindDeviceId(2)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.ok([1, 2].includes(store.records.get('binding-race').deviceId));
});

test('new device must prove possession of its local approval key before redemption', async () => {
  const store = makeStore();
  const vault = new RimE2EDeviceLinkApprovalVault({ userId: 'redeem-user', store, cryptoRef });
  const local = await vault.getOrCreate();
  const input = {
    userId: 'redeem-user',
    address: encode(new Uint8Array(16)),
    deviceId: 2,
    expiresAt: Date.now() + 10 * 60 * 1000,
    linkToken: 'one-time-link-token',
    envelope: 'opaque-device-link-envelope',
    newDeviceApprovalPublicKey: local.publicKey
  };
  const signature = await vault.signRedeem(input);
  const publicKey = await cryptoRef.subtle.importKey('raw', decode(local.publicKey), { name: 'Ed25519' }, false, ['verify']);
  const challenge = await createDeviceLinkRedeemChallenge({ ...input, cryptoRef });
  assert.equal(await cryptoRef.subtle.verify({ name: 'Ed25519' }, publicKey, decode(signature), challenge), true);
  await assert.rejects(() => vault.signRedeem({
    ...input, newDeviceApprovalPublicKey: encode(new Uint8Array(32).fill(9))
  }), /does not match/);
});

test('approval and redemption vaults refuse expired challenge deadlines', async () => {
  const expired = Date.now() - 1;
  const input = {
    userId: 'expired-user',
    address: encode(new Uint8Array(16)),
    deviceId: 2,
    expiresAt: expired,
    linkToken: 'one-time-token',
    envelope: 'opaque-ciphertext',
    newDeviceApprovalPublicKey: encode(new Uint8Array(32)),
    cryptoRef
  };
  await assert.rejects(() => createDeviceLinkApprovalChallenge(input), /expiry is invalid or expired/);
  await assert.rejects(() => createDeviceLinkRedeemChallenge(input), /expiry is invalid or expired/);
  const retryChallenge = await createDeviceLinkRedeemChallenge({ ...input, allowExpiredForRetry: true });
  assert.ok(retryChallenge instanceof Uint8Array);
});

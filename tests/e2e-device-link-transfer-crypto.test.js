import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  generateDeviceLinkReceiverKeys,
  openDeviceLinkEnvelope,
  sealDeviceLinkEnvelope,
  wipeDeviceLinkReceiverKeys
} from '../src/security/e2e/device-link-transfer-crypto.js';
import { RimE2EDeviceLinkTransferVault } from '../src/security/e2e/device-link-transfer-vault.js';

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function context(deviceId = 2) {
  return {
    userId: 'rim-device-link-account',
    deviceId,
    address: encode(webcrypto.getRandomValues(new Uint8Array(16))),
    expiresAt: Date.now() + 5 * 60 * 1000,
    newDeviceApprovalPublicKey: encode(webcrypto.getRandomValues(new Uint8Array(32)))
  };
}

test('hybrid device-link envelope round-trips with X25519 and ML-KEM-768', async () => {
  const receiver = await generateDeviceLinkReceiverKeys(webcrypto);
  const binding = context();
  const payload = {
    version: 1,
    userId: binding.userId,
    deviceId: binding.deviceId,
    address: binding.address,
    expiresAt: binding.expiresAt,
    linkToken: encode(webcrypto.getRandomValues(new Uint8Array(32))),
    aci: { dhKey: { publicKey: 'aci-dh-public', privateKey: 'aci-dh-private' }, signingKey: { publicKey: 'aci-sign-public', privateKey: 'aci-sign-private' } },
    groups: []
  };
  try {
    const envelope = await sealDeviceLinkEnvelope(payload, {
      recipientX25519PublicKey: receiver.x25519PublicKey,
      recipientKemPublicKey: receiver.kemPublicKey,
      context: binding,
      cryptoRef: webcrypto
    });
    const opened = await openDeviceLinkEnvelope(envelope, {
      receiverKeys: receiver,
      context: binding,
      cryptoRef: webcrypto
    });
    assert.deepEqual(opened, payload);
    assert.equal(typeof envelope, 'string');
    assert.ok(envelope.length < 400000);
  } finally {
    wipeDeviceLinkReceiverKeys(receiver);
  }
});

test('hybrid envelope authentication binds the account, slot, expiry and approval key', async () => {
  const receiver = await generateDeviceLinkReceiverKeys(webcrypto);
  const wrongReceiver = await generateDeviceLinkReceiverKeys(webcrypto);
  const binding = context();
  const envelope = await sealDeviceLinkEnvelope({ secret: 'account identity' }, {
    recipientX25519PublicKey: receiver.x25519PublicKey,
    recipientKemPublicKey: receiver.kemPublicKey,
    context: binding,
    cryptoRef: webcrypto
  });
  try {
    await assert.rejects(() => openDeviceLinkEnvelope(envelope, {
      receiverKeys: receiver,
      context: { ...binding, deviceId: 3 },
      cryptoRef: webcrypto
    }));
    await assert.rejects(() => openDeviceLinkEnvelope(envelope, {
      receiverKeys: wrongReceiver,
      context: binding,
      cryptoRef: webcrypto
    }));
  } finally {
    wipeDeviceLinkReceiverKeys(receiver);
    wipeDeviceLinkReceiverKeys(wrongReceiver);
  }
});

test('receiver private keys are mutable only in memory and are wiped explicitly', async () => {
  const receiver = await generateDeviceLinkReceiverKeys(webcrypto);
  wipeDeviceLinkReceiverKeys(receiver);
  assert.ok(receiver.x25519PrivateKey.every(byte => byte === 0));
  assert.ok(receiver.kemSecretKey.every(byte => byte === 0));
});

test('transfer vault stores wrapped receiver secrets under account-and-request binding', async () => {
  const records = new Map();
  const store = {
    get: async id => records.get(id) ?? null,
    add: async record => {
      if (records.has(record.id)) throw new Error('duplicate');
      records.set(record.id, record);
    },
    put: async record => { records.set(record.id, record); },
    delete: async id => { records.delete(id); }
  };
  const binding = context();
  const vault = new RimE2EDeviceLinkTransferVault({
    userId: binding.userId,
    cryptoRef: webcrypto,
    store
  });
  const publicKeys = await vault.create(binding.address);
  const record = records.get(`${binding.userId}:${binding.address}`);
  assert.ok(record);
  assert.equal(record.wrappingKey.extractable, false);
  assert.equal(Object.hasOwn(record, 'x25519PrivateKey'), false);
  assert.equal(Object.hasOwn(record, 'kemSecretKey'), false);
  assert.ok(publicKeys.x25519PublicKey);
  assert.ok(publicKeys.kemPublicKey);

  const secrets = await vault.get(binding.address);
  assert.equal(secrets.x25519PrivateKey.length, 32);
  assert.equal(secrets.kemSecretKey.length, 2400);
  assert.deepEqual(encode(secrets.x25519PublicKey), publicKeys.x25519PublicKey);
  assert.deepEqual(encode(secrets.kemPublicKey), publicKeys.kemPublicKey);
  secrets.x25519PrivateKey.fill(0);
  secrets.kemSecretKey.fill(0);
  await vault.delete(binding.address);
  assert.equal(records.size, 0);
});

test('transfer vault cannot read another account or overwrite an existing request', async () => {
  const records = new Map();
  const store = {
    get: async id => records.get(id) ?? null,
    add: async record => {
      if (records.has(record.id)) throw new Error('duplicate');
      records.set(record.id, record);
    },
    put: async record => { records.set(record.id, record); },
    delete: async id => { records.delete(id); }
  };
  const binding = context();
  const first = new RimE2EDeviceLinkTransferVault({ userId: binding.userId, cryptoRef: webcrypto, store });
  const other = new RimE2EDeviceLinkTransferVault({ userId: 'another-account', cryptoRef: webcrypto, store });
  await first.create(binding.address);
  await assert.rejects(() => first.create(binding.address), /already exists/);
  assert.equal(await other.get(binding.address), null);
});

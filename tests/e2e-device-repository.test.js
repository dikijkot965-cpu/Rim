import test from 'node:test';
import assert from 'node:assert/strict';
import { E2EDeviceRepository } from '../src/infrastructure/supabase/e2e-device-repository.js';

test('E2E device registration publishes public identity and prekeys without persisting private material', async () => {
  const calls = [];
  const identity = {
    deviceId: 'device-1',
    publicKey: 'dh-public',
    signPublicKey: 'sign-public',
    fingerprint: 'fingerprint',
    signedPrekey: { keyId: 7, publicKey: 'signed-public', signature: 'signature' },
    oneTimePrekeys: [{ keyId: 8, publicKey: 'otp-public' }]
  };
  const client = {
    from(table) {
      return {
        upsert: async (payload, options) => {
          calls.push({ table, payload, options });
          return { error: null };
        }
      };
    }
  };
  const repository = new E2EDeviceRepository({
    client,
    identityVault: { getOrCreate: async () => identity },
    cryptoRef: globalThis.crypto,
    clock: () => new Date('2026-12-30T00:00:00.000Z')
  });
  const result = await repository.registerCurrentDevice('user-1', 'A'.repeat(100));
  assert.deepEqual(result, { deviceId: 'device-1', fingerprint: 'fingerprint', oneTimePrekeys: 1 });
  assert.equal(calls.length, 3);
  assert.equal(calls[0].table, 'rim_e2e_devices');
  assert.equal(calls[0].payload.device_label.length, 80);
  assert.equal(calls[0].payload.identity_dh_public, 'dh-public');
  assert.equal('privateKey' in calls[0].payload, false);
  assert.equal(calls[1].table, 'rim_e2e_signed_prekeys');
  assert.equal(calls[1].payload.expires_at, '2027-01-06T00:00:00.000Z');
  assert.equal(calls[2].table, 'rim_e2e_one_time_prekeys');
  assert.equal(calls[2].payload[0].public_key, 'otp-public');
});

test('E2E bundle claim rejects an invalid signed prekey and accepts only verified bundles', async () => {
  const client = { rpc: async () => ({ data: { identity_sign_public: 'identity', signed_prekey: { key_id: 3, public_key: 'pk', signature: 'bad' } }, error: null }) };
  const repository = new E2EDeviceRepository({
    client,
    identityVault: { getOrCreate: async () => { throw new Error('not used'); } },
    cryptoRef: globalThis.crypto
  });
  repository.engine = { verifySignedPrekey: async () => false };
  await assert.rejects(() => repository.claimBundle('user-2'), /signature is invalid/);
  repository.engine = { verifySignedPrekey: async () => true };
  const bundle = await repository.claimBundle('user-2');
  assert.equal(bundle.signatureVerified, true);
});

test('E2E device registration stops after a failed public identity write', async () => {
  const calls = [];
  const client = {
    from(table) {
      return { upsert: async () => { calls.push(table); return { error: new Error('database unavailable') }; } };
    }
  };
  const repository = new E2EDeviceRepository({
    client,
    identityVault: { getOrCreate: async () => ({
      deviceId: 'device-1', publicKey: 'dh', signPublicKey: 'sign', fingerprint: 'fp',
      signedPrekey: { keyId: 1, publicKey: 'pk', signature: 'sig' }
    }) },
    cryptoRef: globalThis.crypto
  });
  await assert.rejects(() => repository.registerCurrentDevice('user-1'), /database unavailable/);
  assert.deepEqual(calls, ['rim_e2e_devices']);
});

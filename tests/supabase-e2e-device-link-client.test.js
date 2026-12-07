import test from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseE2EDeviceLinkClient } from '../src/security/e2e/supabase-e2e-device-link-client.js';

const TEST_NOW = 1_790_000_000_000;
const TEST_EXPIRY = TEST_NOW + 10 * 60 * 1000;
const b64 = (length, char = 'A') => Buffer.from(new Uint8Array(length).fill(char.charCodeAt(0))).toString('base64url');
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const base64UrlAlias = value => {
  const index = BASE64URL_ALPHABET.indexOf(value.at(-1));
  if (index < 0 || index >= 63) throw new Error('No non-canonical alias available for test vector.');
  return value.slice(0, -1) + BASE64URL_ALPHABET[index + 1];
};
function clientWith(invoke) {
  const calls = [];
  const client = new SupabaseE2EDeviceLinkClient({
    clock: () => TEST_NOW,
    client: { functions: { invoke: async (name, options) => {
      calls.push({ name, body: options.body });
      return invoke(name, options);
    } } }
  });
  return { client, calls };
}

test('device-link client reads and binds the primary device approval key', async () => {
  const { client, calls } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'get_primary_key'
      ? { deviceId: 1, publicKey: null }
      : { deviceId: 1, publicKey: b64(32, 'B') } }, error: null
  }));
  assert.deepEqual(await client.getPrimaryApprovalKey(), { deviceId: 1, publicKey: null });
  assert.deepEqual(await client.setPrimaryApprovalKey({
    publicKey: b64(32, 'B'), identityProof: b64(64, 'C')
  }), { deviceId: 1, publicKey: b64(32, 'B') });
  assert.deepEqual(calls.map(call => call.body.action), ['get_primary_key', 'set_primary_key']);
  assert.equal('userId' in calls[1].body, false);
});

test('device-link client rejects non-canonical base64url aliases even when they decode to the same bytes', async () => {
  const canonicalKey = b64(32);
  const aliasedKey = base64UrlAlias(canonicalKey);
  assert.notEqual(canonicalKey, aliasedKey);
  assert.deepEqual(
    Buffer.from(canonicalKey, 'base64url'),
    Buffer.from(aliasedKey, 'base64url')
  );

  const aliasedPrimary = clientWith(async () => ({
    data: { result: { deviceId: 1, publicKey: aliasedKey } }, error: null
  })).client;
  await assert.rejects(() => aliasedPrimary.getPrimaryApprovalKey(), /public key encoding/);

  const beginClient = clientWith(async () => ({
    data: { result: { deviceId: 2, expiresAt: TEST_EXPIRY } }, error: null
  })).client;
  const args = {
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: canonicalKey
  };
  await assert.rejects(() => beginClient.begin({
    ...args, address: base64UrlAlias(args.address)
  }), /address encoding/);
  await assert.rejects(() => beginClient.begin({
    ...args, deviceLinkApprovalPublicKey: aliasedKey
  }), /new device approval public key encoding/);
});

test('device-link client rejects malformed primary approval keys and wrong slots', async () => {
  const { client } = clientWith(async () => ({
    data: { result: { deviceId: 2, publicKey: b64(32) } }, error: null
  }));
  await assert.rejects(() => client.getPrimaryApprovalKey(), /invalid primary device ID/);
  const malformed = clientWith(async () => ({
    data: { result: { deviceId: 1, publicKey: 'not-a-key' } }, error: null
  })).client;
  await assert.rejects(() => malformed.getPrimaryApprovalKey(), /public key encoding/);
  await assert.rejects(() => malformed.setPrimaryApprovalKey({
    publicKey: b64(32), identityProof: b64(63)
  }), /identity proof length/);
});

test('begin requires and transports the new device approval public key', async () => {
  const { client, calls } = clientWith(async () => ({
    data: { result: { deviceId: 3, expiresAt: TEST_EXPIRY } }, error: null
  }));
  const result = await client.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: b64(32, 'D')
  });
  assert.equal(result.deviceId, 3);
  assert.equal(calls[0].body.deviceLinkApprovalPublicKey, b64(32, 'D'));
  await assert.rejects(() => client.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: b64(31)
  }), /new device approval public key length/);
});

test('request returns a validated new-device approval key bound to the requested address', async () => {
  const address = b64(16);
  const { client } = clientWith(async () => ({
    data: { result: {
      deviceId: 2, address, x25519PublicKey: b64(32), kemPublicKey: b64(1184),
      deviceLinkApprovalPublicKey: b64(32, 'E'), expiresAt: TEST_EXPIRY, state: 'pending'
    } }, error: null
  }));
  const request = await client.getRequest(address);
  assert.equal(request.deviceLinkApprovalPublicKey, b64(32, 'E'));
  const mismatched = clientWith(async () => ({
    data: { result: {
      deviceId: 2, address: b64(16, 'B'), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
      deviceLinkApprovalPublicKey: b64(32), expiresAt: TEST_EXPIRY, state: 'pending'
    } }, error: null
  })).client;
  await assert.rejects(() => mismatched.getRequest(address), /different request address/);
});

test('approval and redemption send only signatures, ciphertext and one-time tokens', async () => {
  const { client, calls } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'approve'
      ? { approved: true, deviceId: 2 }
      : body.action === 'status'
        ? { deviceId: 2, state: 'approved', envelope: 'opaque-ciphertext', expiresAt: TEST_EXPIRY }
        : 2 }, error: null
  }));
  assert.deepEqual(await client.approve({
    address: b64(16), envelope: 'opaque-ciphertext', linkToken: 'one-time-token', signature: b64(64)
  }), { approved: true, deviceId: 2 });
  const approvalVault = {
    getOrCreate: async () => ({ publicKey: b64(32, 'E'), deviceId: null }),
    signRedeem: async () => b64(64, 'F'),
    bindDeviceId: async slot => slot
  };
  await assert.rejects(() => client.register({ deviceId: 2, linkToken: 'one-time-token' }), /approval vault is required/);
  assert.equal(await client.register({
    userId: 'user-1', address: b64(16), deviceId: 2, expiresAt: TEST_EXPIRY,
    envelope: 'opaque-ciphertext', linkToken: 'one-time-token', approvalVault
  }), 2);
  assert.equal('privateKey' in calls[0].body, false);
  assert.equal('privateKey' in calls[1].body, false);
  assert.equal(calls[2].body.newDeviceProof, b64(64, 'F'));
});

test('begin, approve and register can be bound to the local device approval vault', async () => {
  const publicKey = b64(32, 'F');
  const signature = b64(64, 'G');
  const calls = [];
  let bound = null;
  const approvalVault = {
    getOrCreate: async () => ({ publicKey, deviceId: null }),
    signApproval: async input => { calls.push({ signed: input }); return signature; },
    signRedeem: async input => { calls.push({ redeem: input }); return signature; },
    bindDeviceId: async deviceId => { bound = deviceId; return deviceId; }
  };
  const { client } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'approve'
      ? { approved: true, deviceId: 2 }
      : body.action === 'register' ? 2
        : body.action === 'status'
          ? { deviceId: 2, state: 'approved', envelope: 'ciphertext', expiresAt: TEST_EXPIRY }
          : { deviceId: 2, expiresAt: TEST_EXPIRY } }, error: null
  }));
  await client.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: publicKey, approvalVault
  });
  const approved = await client.approveWithPrimaryVault({
    userId: 'user-1', address: b64(16), envelope: 'ciphertext', linkToken: 'token',
    deviceId: 2, expiresAt: TEST_EXPIRY, newDeviceApprovalPublicKey: publicKey, approvalVault
  });
  assert.equal(approved.approved, true);
  assert.equal(calls[0].signed.newDeviceApprovalPublicKey, publicKey);
  assert.equal(await client.register({
    userId: 'user-1', address: b64(16), deviceId: 2, expiresAt: TEST_EXPIRY,
    envelope: 'ciphertext', linkToken: 'token', approvalVault
  }), 2);
  assert.equal(bound, 2);
});

test('begin refuses an approval key already bound to a local device slot', async () => {
  const { client } = clientWith(async () => ({ data: { result: { deviceId: 2, expiresAt: TEST_EXPIRY } }, error: null }));
  await assert.rejects(() => client.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: b64(32), approvalVault: {
      getOrCreate: async () => ({ publicKey: b64(32), deviceId: 1 })
    }
  }), /already bound/);
});

test('device-link client rejects Unix seconds, expired deadlines and unreasonable TTLs', async () => {
  const make = expiresAt => clientWith(async () => ({
    data: { result: { deviceId: 2, expiresAt } }, error: null
  })).client;
  const args = {
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184),
    deviceLinkApprovalPublicKey: b64(32)
  };
  await assert.rejects(() => make(Math.floor(TEST_EXPIRY / 1000)).begin(args), /invalid or expired expiry timestamp/);
  await assert.rejects(() => make(TEST_NOW).begin(args), /invalid or expired expiry timestamp/);
  await assert.rejects(() => make(TEST_NOW + 60 * 60 * 1000).begin(args), /invalid or expired expiry timestamp/);
  assert.equal((await make(TEST_EXPIRY).begin(args)).expiresAt, TEST_EXPIRY);
});

test('register permits an expired deadline only after server-confirmed redemption', async () => {
  const expired = TEST_NOW - 1000;
  let signedRetry = false;
  const approvalVault = {
    getOrCreate: async () => ({ publicKey: b64(32, 'E'), deviceId: 2 }),
    signRedeem: async input => { signedRetry = input.allowExpiredForRetry === true; return b64(64, 'F'); },
    bindDeviceId: async slot => slot
  };
  const { client, calls } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'status'
      ? { deviceId: 2, state: 'redeemed', envelope: 'ciphertext', expiresAt: expired }
      : 2 }, error: null
  }));
  assert.equal(await client.register({
    userId: 'user-1', address: b64(16), deviceId: 2, expiresAt: expired,
    envelope: 'ciphertext', linkToken: 'token', approvalVault
  }), 2);
  assert.equal(signedRetry, true);
  assert.equal(calls[1].body.newDeviceProof, b64(64, 'F'));
});

test('register refuses expired approval requests before signing a redemption proof', async () => {
  let signed = false;
  const approvalVault = {
    getOrCreate: async () => ({ publicKey: b64(32, 'E'), deviceId: null }),
    signRedeem: async () => { signed = true; return b64(64, 'F'); },
    bindDeviceId: async slot => slot
  };
  const { client } = clientWith(async () => ({
    data: { result: { deviceId: 2, state: 'approved', envelope: 'ciphertext', expiresAt: TEST_NOW - 1000 } }, error: null
  }));
  await assert.rejects(() => client.register({
    userId: 'user-1', address: b64(16), deviceId: 2, expiresAt: TEST_NOW - 1000,
    envelope: 'ciphertext', linkToken: 'token', approvalVault
  }), /invalid or expired expiry timestamp/);
  assert.equal(signed, false);
});

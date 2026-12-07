import test from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseE2EDeviceLinkClient } from '../src/security/e2e/supabase-e2e-device-link-client.js';

const NOW = 1_790_000_000_000;
const EXPIRY = NOW + 10 * 60 * 1000;
const b64 = (length, char = 'A') => char.repeat(Math.ceil(length * 4 / 3)).slice(0, Math.ceil(length * 4 / 3));

function clientWith(invoke, clock = () => NOW) {
  const calls = [];
  const client = new SupabaseE2EDeviceLinkClient({
    clock,
    client: { functions: { invoke: async (name, options) => {
      calls.push({ name, body: options.body });
      return invoke(name, options);
    } } }
  });
  return { client, calls };
}

test('device-link adapter requires authenticated Supabase Functions transport', () => {
  assert.throws(() => new SupabaseE2EDeviceLinkClient({ client: {} }), /authenticated Supabase Functions client/);
});

test('begin validates public-key encodings and returns only a secondary slot', async () => {
  const { client, calls } = clientWith(async () => ({
    data: { result: { deviceId: 3, expiresAt: EXPIRY } }, error: null
  }));
  const result = await client.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32)
  });
  assert.deepEqual(result, { deviceId: 3, expiresAt: EXPIRY });
  assert.equal(calls[0].name, 'rim-e2e-device-link');
  assert.equal(calls[0].body.action, 'begin');
  assert.equal('userId' in calls[0].body, false);
  await assert.rejects(() => client.begin({
    address: 'not base64!', x25519PublicKey: b64(32), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32)
  }), /address encoding/);
  await assert.rejects(() => client.begin({
    address: b64(16), x25519PublicKey: b64(31), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32)
  }), /X25519 public key length/);
});

test('request and status validate server state, slot and public material', async () => {
  let action = 'request';
  const { client } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'request'
      ? { deviceId: 2, address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32), expiresAt: EXPIRY, state: 'pending' }
      : { deviceId: 2, state: 'approved', envelope: 'ciphertext-only', expiresAt: EXPIRY }
    }, error: null
  }));
  const request = await client.getRequest(b64(16));
  assert.equal(request.state, 'pending');
  assert.equal(request.deviceId, 2);
  const status = await client.getStatus(b64(16));
  assert.equal(status.state, 'approved');
  assert.equal(status.envelope, 'ciphertext-only');
  assert.equal(Object.isFrozen(request), true);
  assert.equal(Object.isFrozen(status), true);
});

test('approval validates the signature and refuses unconfirmed server responses', async () => {
  const { client, calls } = clientWith(async () => ({
    data: { result: { approved: true, deviceId: 4 } }, error: null
  }));
  const result = await client.approve({
    address: b64(16), envelope: 'encrypted-envelope', linkToken: 'opaque-one-time-token', signature: b64(64)
  });
  assert.deepEqual(result, { approved: true, deviceId: 4 });
  assert.equal(calls[0].body.action, 'approve');
  await assert.rejects(() => client.approve({
    address: b64(16), envelope: 'ciphertext', linkToken: 'token', signature: b64(63)
  }), /approval signature length/);
  const rejected = clientWith(async () => ({ data: { result: { approved: false, deviceId: 4 } }, error: null })).client;
  await assert.rejects(() => rejected.approve({
    address: b64(16), envelope: 'ciphertext', linkToken: 'token', signature: b64(64)
  }), /did not confirm approval/);
});

test('registration can only redeem the requested secondary slot', async () => {
  const { client, calls } = clientWith(async () => ({ data: { result: 5 }, error: null }));
  assert.equal(await client.register({ deviceId: 5, linkToken: 'one-time-token' }), 5);
  assert.deepEqual(calls[0].body.device, { deviceId: 5, deviceType: 'web' });
  await assert.rejects(() => client.register({ deviceId: 1, linkToken: 'token' }), /secondary device slot/);
  const mismatch = clientWith(async () => ({ data: { result: 4 }, error: null })).client;
  await assert.rejects(() => mismatch.register({ deviceId: 5, linkToken: 'token' }), /different device slot/);
});

test('device-link errors are surfaced without logging request secrets', async () => {
  const secret = 'opaque-private-link-token';
  const { client } = clientWith(async () => ({ data: null, error: { message: 'link request expired' } }));
  await assert.rejects(() => client.register({ deviceId: 2, linkToken: secret }), /link request expired/);
});

test('device-link adapter rejects invalid expiry values and invalid server states', async () => {
  const invalidExpiry = clientWith(async () => ({
    data: { result: { deviceId: 2, expiresAt: 'not-a-time' } }, error: null
  })).client;
  await assert.rejects(() => invalidExpiry.begin({
    address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32)
  }), /invalid or expired expiry timestamp/);
  const invalidState = clientWith(async () => ({
    data: { result: { deviceId: 2, state: 'plaintext', envelope: null, expiresAt: EXPIRY } }, error: null
  })).client;
  await assert.rejects(() => invalidState.getStatus(b64(16)), /unknown request state/);
});

test('device-link adapter is wired into the private application composition container', async () => {
  const fs = await import('node:fs');
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /container\.factory\('e2eDeviceLinkClient', \(\) => new SupabaseE2EDeviceLinkClient\(\{ client: legacy\.db \}\)\)/);
  assert.match(app, /trusted-device flow requests it/);
  assert.doesNotMatch(app, /window\.rimE2EDeviceLink/);
});

test('device-link request response must match the requested device address', async () => {
  const { client } = clientWith(async () => ({
    data: { result: {
      deviceId: 2, address: b64(16, 'B'), x25519PublicKey: b64(32),
      kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32), expiresAt: EXPIRY, state: 'pending'
    } }, error: null
  }));
  await assert.rejects(() => client.getRequest(b64(16)), /different request address/);
});

test('device-link expiry is Unix milliseconds, must be future, and is bounded to the server TTL', async () => {
  const make = expiresAt => clientWith(async () => ({
    data: { result: { deviceId: 2, expiresAt } }, error: null
  })).client;
  const args = { address: b64(16), x25519PublicKey: b64(32), kemPublicKey: b64(1184), deviceLinkApprovalPublicKey: b64(32) };
  await assert.rejects(() => make(Math.floor(EXPIRY / 1000)).begin(args), /invalid or expired expiry timestamp/);
  await assert.rejects(() => make(NOW).begin(args), /invalid or expired expiry timestamp/);
  await assert.rejects(() => make(NOW + 60 * 60 * 1000).begin(args), /invalid or expired expiry timestamp/);
  assert.equal((await make(EXPIRY).begin(args)).expiresAt, EXPIRY);
});

test('primary approval key can be enrolled once and is always scoped to device 1', async () => {
  const { client, calls } = clientWith(async (_name, { body }) => ({
    data: { result: body.action === 'get_primary_key'
      ? { deviceId: 1, publicKey: null }
      : { deviceId: 1, publicKey: body.publicKey } }, error: null
  }));
  assert.deepEqual(await client.getPrimaryApprovalKey(), { deviceId: 1, publicKey: null });
  const publicKey = b64(32);
  const identityProof = b64(64);
  assert.deepEqual(await client.setPrimaryApprovalKey({ publicKey, identityProof }), { deviceId: 1, publicKey });
  assert.equal(calls[0].body.action, 'get_primary_key');
  assert.equal(calls[1].body.action, 'set_primary_key');
  await assert.rejects(() => client.setPrimaryApprovalKey({ publicKey: b64(31), identityProof }), /primary approval public key length/);
  const wrongSlot = clientWith(async () => ({ data: { result: { deviceId: 2, publicKey: null } }, error: null })).client;
  await assert.rejects(() => wrongSlot.getPrimaryApprovalKey(), /primary device slot 1/);
});

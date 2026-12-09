import test from 'node:test';
import assert from 'node:assert/strict';
import { createSignalProtocolClient } from '@open-e2ee/signal-protocol-sdk';
import { inMemoryStore } from '@open-e2ee/signal-protocol-sdk/local/store/memory';
import { SupabaseSignalProtocolRelay } from '../src/security/e2e/supabase-signal-relay.js';

class RelayBackend {
  constructor() {
    this.devices = new Map();
    this.identities = new Map();
    this.prekeys = new Map();
    this.envelopes = new Map();
    this.channels = new Set();
    this.nextId = 1;
  }
  key(user, device) { return `${user}:${device}`; }
  async invoke(action, body) {
    if (action === 'register_device') {
      const id = Number(body.device.deviceId || 1);
      const key = this.key(body.userId, id);
      if (this.devices.get(key)?.registered) throw new Error('primary_device_already_registered');
      this.devices.set(key, { deviceId: id, registered: false, enabled: true, deviceType: body.device.deviceType || 'web' });
      return id;
    }
    if (action === 'get_devices' || action === 'get_active_devices') {
      const rows = [...this.devices.entries()].filter(([key, row]) => key.startsWith(`${body.userId}:`) && row.registered && row.enabled).map(([, row]) => ({ ...row }));
      return action === 'get_active_devices' ? rows.map(row => ({ userId: body.userId, deviceId: row.deviceId })) : rows;
    }
    if (action === 'provision_identity' || action === 'rotate_identity') {
      const identityKey = `${body.userId}:${body.identityType || 'aci'}`;
      const existing = this.identities.get(identityKey);
      if (action === 'provision_identity' && existing && JSON.stringify(existing.identity) !== JSON.stringify(body.identity)) throw new Error('identity_tuple_mismatch_requires_rotation');
      this.identities.set(identityKey, { identity: body.identity, registrationId: body.registrationId });
      const device = this.devices.get(this.key(body.userId, body.deviceId));
      if (!device) throw new Error('device_not_active');
      device.registrationId = body.registrationId;
      device.registered = true;
      return true;
    }
    if (action === 'get_identity') return this.identities.get(`${body.userId}:${body.identityType || 'aci'}`)?.identity || null;
    if (action === 'upload_prekeys') {
      const key = `${body.userId}:${body.identityType || 'aci'}:${body.deviceId}`;
      const inventory = this.prekeys.get(key) || { ecPreKey: [], ecSignedPreKey: null, kemOneTimePreKey: [], kemLastResortPreKey: null };
      for (const item of body.keys) {
        if (item.type === 'ecPreKey') inventory.ecPreKey.push(item);
        else if (item.type === 'ecSignedPreKey') inventory.ecSignedPreKey = item;
        else if (item.type === 'kemOneTimePreKey') inventory.kemOneTimePreKey.push(item);
        else if (item.type === 'kemLastResortPreKey') inventory.kemLastResortPreKey = item;
      }
      this.prekeys.set(key, inventory);
      console.log('[relay-test] upload_prekeys', { deviceId: Number(body.deviceId), keys: body.keys.map(({ type, keyId }) => ({ type, keyId })) });
      return true;
    }
    if (action === 'prekey_inventory') {
      const inv = this.prekeys.get(`${body.userId}:${body.identityType || 'aci'}:${body.deviceId}`) || {};
      return { ecSignedPreKey: inv.ecSignedPreKey || null, kemLastResortPreKey: inv.kemLastResortPreKey || null, ecOneTimePreKeyCount: inv.ecPreKey?.length || 0, kemOneTimePreKeyCount: inv.kemOneTimePreKey?.length || 0 };
    }
    if (action === 'prekey_metadata') {
      const inv = this.prekeys.get(`${body.userId}:${body.identityType || 'aci'}:${body.deviceId}`) || {};
      return body.keyType === 'ecSignedPreKey' ? inv.ecSignedPreKey || null : inv.kemLastResortPreKey || null;
    }
    if (action === 'clear_stale_kem') return { cleared: 0 };
    if (action === 'fetch_prekey_bundle') {
      if (!Number.isInteger(Number(body.requesterDeviceId)) || Number(body.requesterDeviceId) < 1) throw new Error('requester_device_not_registered');
      const key = `${body.userId}:${body.identityType || 'aci'}:${body.deviceId}`;
      const inv = this.prekeys.get(key);
      const identity = this.identities.get(`${body.userId}:${body.identityType || 'aci'}`);
      const device = this.devices.get(this.key(body.userId, Number(body.deviceId)));
      if (!inv || !identity || !device?.registered || !inv.ecSignedPreKey || !inv.kemLastResortPreKey) return null;
      const ec = inv.ecPreKey.shift();
      const kem = inv.kemOneTimePreKey.shift();
      console.log('[relay-test] fetch_prekey_bundle', {
        targetDeviceId: Number(body.deviceId), requesterDeviceId: Number(body.requesterDeviceId),
        registrationId: device.registrationId, signedPreKeyId: inv.ecSignedPreKey.keyId,
        ecPreKeyId: ec?.keyId ?? null, kemPreKeyId: kem?.keyId ?? null
      });
      return { registrationId: device.registrationId, deviceId: Number(body.deviceId), identity: identity.identity,
        ecSignedPreKey: inv.ecSignedPreKey,
        ...(ec ? { ecOneTimePreKey: { keyId: ec.keyId, publicKey: ec.publicKey } } : {}),
        ...(kem ? { kemOneTimePreKey: kem } : { kemLastResortPreKey: inv.kemLastResortPreKey }) };
    }
    if (action === 'send') {
      const envelope = { ...body.envelope, id: `env-${this.nextId++}`, serverTimestamp: Date.now() };
      this.envelopes.set(envelope.id, envelope);
      for (const channel of this.channels) {
        if (channel.connected && channel.userId === envelope.targetUserId && channel.deviceId === Number(envelope.targetDeviceId)) {
          channel.callback?.({ new: {
            id: `wake-${envelope.id}`,
            target_user_id: envelope.targetUserId,
            target_device_id: envelope.targetDeviceId,
            created_at: new Date(envelope.serverTimestamp).toISOString()
          } });
        }
      }
      return { messageId: envelope.id, serverTimestamp: envelope.serverTimestamp, duplicate: false, expiresAt: Date.now()+86400000 };
    }
    if (action === 'pull') {
      const device = this.devices.get(this.key(body.userId, Number(body.deviceId)));
      if (!device?.registered || !device.enabled) throw new Error('device_not_registered');
      return [...this.envelopes.values()].filter(row => row.targetUserId === body.userId && Number(row.targetDeviceId) === Number(body.deviceId)).map(row => ({
        id: row.id,
        targetUserId: row.targetUserId,
        targetDeviceId: Number(row.targetDeviceId),
        senderUserId: row.senderUserId,
        senderDeviceId: Number(row.senderDeviceId),
        ciphertext: row.ciphertext,
        messageType: row.messageType,
        deliveryClass: row.deliveryClass,
        timestamp: Number(row.timestamp),
        clientMessageId: row.clientMessageId || null,
        serverTimestamp: row.serverTimestamp,
        cursorCreatedAt: new Date(row.serverTimestamp).toISOString(),
        cursorId: row.id
      }));
    }
    if (action === 'mark_delivered') { this.envelopes.delete(body.envelopeId); return true; }
    throw new Error(`unsupported_action:${action}`);
  }
  setChannelStatus(userId, deviceId, status) {
    for (const channel of this.channels) {
      if (channel.userId !== userId || channel.deviceId !== Number(deviceId)) continue;
      channel.connected = status === 'SUBSCRIBED';
      channel.statusCallback?.(status);
    }
  }
  client(userId) {
    const backend = this;
    return {
      functions: { invoke: async (_name, { body }) => {
        try { return { data: { result: await backend.invoke(body.action, { ...body, userId: body.userId || userId }) }, error: null }; }
        catch (error) { return { data: null, error: { message: error.message } }; }
      } },
      channel(name) {
        const match = name.match(/^rim-e2e-mailbox:([^:]+):(\d+)$/);
        const channel = { userId: match?.[1], deviceId: Number(match?.[2]), callback: null, statusCallback: null, connected: false,
          on(_type, _config, callback) { this.callback = callback; return this; },
          subscribe(callback) { this.statusCallback = callback; this.connected = true; backend.channels.add(this); callback?.('SUBSCRIBED'); return this; } };
        return channel;
      },
      removeChannel(channel) { channel.connected = false; backend.channels.delete(channel); return Promise.resolve('ok'); }
    };
  }
}

async function waitFor(promise, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Timed out waiting for RIM relay-adapter decryption.')), timeoutMs); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test('OpenE2EE PQ/Braid two-account round trip uses the actual RIM Supabase relay adapter contract', async t => {
  const backend = new RelayBackend();
  const aliceRelay = new SupabaseSignalProtocolRelay({ client: backend.client('rim-e2e-alice'), userId: 'rim-e2e-alice' });
  const bobRelay = new SupabaseSignalProtocolRelay({ client: backend.client('rim-e2e-bob'), userId: 'rim-e2e-bob' });
  await aliceRelay.registerDevice('rim-e2e-alice', { deviceId: 1, deviceType: 'web' });
  await bobRelay.registerDevice('rim-e2e-bob', { deviceId: 1, deviceType: 'web' });
  const alice = await createSignalProtocolClient({
    identity: { userId: 'rim-e2e-alice' }, adapters: { storage: inMemoryStore(), relay: aliceRelay },
    protocol: { postQuantum: 'required', braid: 'required' }
  });
  let received;
  let resolveReceived;
  const receivedPromise = new Promise(resolve => { resolveReceived = resolve; });
  const bob = await createSignalProtocolClient({
    identity: { userId: 'rim-e2e-bob' }, adapters: { storage: inMemoryStore(), relay: bobRelay },
    protocol: { postQuantum: 'required', braid: 'required' },
    hooks: { onMessageDecrypted: async message => { received = message; resolveReceived(message); } }
  });
  t.after(async () => {
    await alice.stop?.(); await bob.stop?.(); await alice.close?.(); await bob.close?.();
    await aliceRelay.dispose(); await bobRelay.dispose();
  });
  await alice.syncToServer();
  await bob.syncToServer();
  bob.startRelaySubscription();
  const sent = await alice.send('rim-e2e-bob', 'RIM actual relay-adapter PQ/Braid round-trip', { clientMessageId: 'adapter-test-1' });
  await waitFor(receivedPromise, 10000);
  assert.equal(received.content, 'RIM actual relay-adapter PQ/Braid round-trip');
  assert.equal(received.senderId, 'rim-e2e-alice');
  assert.equal(sent.recipientDeviceCount, 1);
});

import { RimSignalProtocolRuntime } from '../src/security/e2e/signal-protocol-runtime.js';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

class TestLocalMessageStore {
  constructor() { this.rows = new Map(); }
  async put(message) {
    const row = { ...message };
    this.rows.set(String(row.messageId), row);
    return row;
  }
  async acceptIncoming(envelope, { expectedUserId } = {}) {
    const payload = JSON.parse(String(envelope?.content || ''));
    if (payload.type !== 'rim.chat.text.v1' || !payload.conversationId || typeof payload.body !== 'string') return null;
    return this.put({
      messageId: envelope.messageId,
      conversationId: payload.conversationId,
      body: payload.body,
      senderId: envelope.senderId,
      recipientId: payload.recipientId || expectedUserId || '',
      replyTo: payload.replyTo || null,
      timestamp: Number(payload.timestamp || envelope.timestamp || Date.now()),
      direction: 'incoming'
    });
  }
  async getConversation(conversationId) {
    return [...this.rows.values()].filter(row => String(row.conversationId) === String(conversationId));
  }
  close() {}
}

test('RIM runtime performs two-account Signal PQ/Braid send, decrypt and local timeline persistence', async t => {
  const backend = new RelayBackend();
  const users = { alice: { id: 'rim-runtime-alice' }, bob: { id: 'rim-runtime-bob' } };
  const stores = { alice: new TestLocalMessageStore(), bob: new TestLocalMessageStore() };
  const createRuntime = name => new RimSignalProtocolRuntime({
    getUser: () => users[name],
    messageStore: stores[name],
    relayFactory: ({ userId }) => new SupabaseSignalProtocolRelay({ client: backend.client(userId), userId }),
    onDecryptedMessage: (envelope, context) => stores[name].acceptIncoming(envelope, context),
    importSdk: async () => await import('@open-e2ee/signal-protocol-sdk'),
    importWebSqliteStore: async () => ({ webSqliteStore: async () => inMemoryStore() }),
    environment: { ...globalThis, isSecureContext: true, indexedDB: {}, crypto: globalThis.crypto }
  });
  const alice = createRuntime('alice');
  const bob = createRuntime('bob');
  t.after(async () => { await alice.dispose(); await bob.dispose(); });

  const [aliceState, bobState] = await Promise.all([alice.startIncoming(), bob.startIncoming()]);
  assert.equal(aliceState.protocolReady, false, 'mock transport must never promote production readiness');
  assert.equal(bobState.protocolReady, false, 'mock transport must never promote production readiness');

  const sent = await alice.sendDirect('rim-runtime-bob', 'RIM runtime end-to-end integration proof', {
    conversationId: 'rim-runtime-direct-conversation',
    clientMessageId: 'runtime-integration-158-1'
  });
  assert.ok(sent.messageId);
  assert.equal(sent.localPersisted, true);
  const relayEnvelope = [...backend.envelopes.values()].find(row => row.targetUserId === 'rim-runtime-bob');
  assert.ok(relayEnvelope?.ciphertext, 'relay must receive an opaque ciphertext envelope');
  assert.equal(Object.hasOwn(relayEnvelope, 'body'), false, 'relay envelope must not expose a plaintext body field');
  assert.equal(Buffer.from(relayEnvelope.ciphertext, 'base64').includes(Buffer.from('RIM runtime end-to-end integration proof')), false, 'plaintext must not appear in the encoded relay ciphertext');

  await waitFor((async () => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const rows = await stores.bob.getConversation('rim-runtime-direct-conversation');
      if (rows.length) return rows[0];
      await delay(20);
    }
    throw new Error('Timed out waiting for runtime local message persistence.');
  })(), 5000);

  const [aliceRows, bobRows] = await Promise.all([
    alice.getLocalConversation('rim-runtime-direct-conversation'),
    bob.getLocalConversation('rim-runtime-direct-conversation')
  ]);
  assert.equal(aliceRows.length, 1);
  assert.equal(aliceRows[0].body, 'RIM runtime end-to-end integration proof');
  assert.equal(aliceRows[0].direction, 'outgoing');
  assert.equal(bobRows.length, 1);
  assert.equal(bobRows[0].body, 'RIM runtime end-to-end integration proof');
  assert.equal(bobRows[0].direction, 'incoming');
  assert.equal(bobRows[0].senderId, 'rim-runtime-alice');
});


test('RIM Signal Relay queues an encrypted DM for an offline registered device and delivers it after reconnect', async t => {
  const backend = new RelayBackend();
  const users = { alice: { id: 'rim-offline-alice' }, bob: { id: 'rim-offline-bob' } };
  const stores = { alice: new TestLocalMessageStore(), bob: new TestLocalMessageStore() };
  const createRuntime = name => new RimSignalProtocolRuntime({
    getUser: () => users[name],
    messageStore: stores[name],
    relayFactory: ({ userId }) => new SupabaseSignalProtocolRelay({ client: backend.client(userId), userId }),
    onDecryptedMessage: (envelope, context) => stores[name].acceptIncoming(envelope, context),
    importSdk: async () => await import('@open-e2ee/signal-protocol-sdk'),
    importWebSqliteStore: async () => ({ webSqliteStore: async () => inMemoryStore() }),
    environment: { ...globalThis, isSecureContext: true, indexedDB: {}, crypto: globalThis.crypto }
  });
  const alice = createRuntime('alice');
  const bob = createRuntime('bob');
  t.after(async () => { await alice.dispose(); await bob.dispose(); });

  // Register Bob and publish his one-time keys without opening his mailbox.
  await bob.initialize();
  await bob.client.syncToServer();
  await alice.startIncoming();
  const sent = await alice.sendDirect('rim-offline-bob', 'queued while Bob is offline', {
    conversationId: 'rim-offline-direct',
    clientMessageId: 'offline-queue-001'
  });
  assert.equal(sent.localPersisted, true);
  assert.ok([...backend.envelopes.values()].some(row => row.targetUserId === 'rim-offline-bob'),
    'the relay must retain opaque ciphertext for an offline registered device');
  const queued = [...backend.envelopes.values()].find(row => row.targetUserId === 'rim-offline-bob');
  assert.equal(Object.hasOwn(queued, 'body'), false);
  assert.equal(Buffer.from(queued.ciphertext, 'base64').includes(Buffer.from('queued while Bob is offline')), false);

  await bob.startIncoming();
  await waitFor((async () => {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const rows = await stores.bob.getConversation('rim-offline-direct');
      if (rows.length === 1) return rows[0];
      await delay(20);
    }
    throw new Error('Offline E2E ciphertext was not decrypted after the recipient connected.');
  })(), 5000);
  const received = await bob.getLocalConversation('rim-offline-direct');
  assert.equal(received[0].body, 'queued while Bob is offline');
  assert.equal(received[0].direction, 'incoming');
});

test('RIM Signal Relay recovers pending ciphertext after a realtime disconnect and resubscription', async t => {
  const backend = new RelayBackend();
  const users = { alice: { id: 'rim-reconnect-alice' }, bob: { id: 'rim-reconnect-bob' } };
  const stores = { alice: new TestLocalMessageStore(), bob: new TestLocalMessageStore() };
  const createRuntime = name => new RimSignalProtocolRuntime({
    getUser: () => users[name],
    messageStore: stores[name],
    relayFactory: ({ userId }) => new SupabaseSignalProtocolRelay({ client: backend.client(userId), userId }),
    onDecryptedMessage: (envelope, context) => stores[name].acceptIncoming(envelope, context),
    importSdk: async () => await import('@open-e2ee/signal-protocol-sdk'),
    importWebSqliteStore: async () => ({ webSqliteStore: async () => inMemoryStore() }),
    environment: { ...globalThis, isSecureContext: true, indexedDB: {}, crypto: globalThis.crypto }
  });
  const alice = createRuntime('alice');
  const bob = createRuntime('bob');
  t.after(async () => { await alice.dispose(); await bob.dispose(); });
  await Promise.all([alice.startIncoming(), bob.startIncoming()]);
  backend.setChannelStatus('rim-reconnect-bob', 1, 'CHANNEL_ERROR');
  await alice.sendDirect('rim-reconnect-bob', 'message queued during relay outage', {
    conversationId: 'rim-reconnect-direct',
    clientMessageId: 'reconnect-queue-001'
  });
  assert.ok([...backend.envelopes.values()].some(row => row.targetUserId === 'rim-reconnect-bob'));
  backend.setChannelStatus('rim-reconnect-bob', 1, 'SUBSCRIBED');
  await waitFor((async () => {
    for (let attempt = 0; attempt < 150; attempt += 1) {
      const rows = await stores.bob.getConversation('rim-reconnect-direct');
      if (rows.length === 1) return rows[0];
      await delay(20);
    }
    throw new Error('Relay did not recover its mailbox after resubscription.');
  })(), 5000);
  const received = await bob.getLocalConversation('rim-reconnect-direct');
  assert.equal(received[0].body, 'message queued during relay outage');
});

test('RIM Signal runtime encrypts group and private-channel fan-out independently for every member', async t => {
  const backend = new RelayBackend();
  const users = {
    alice: { id: 'rim-fanout-alice' },
    bob: { id: 'rim-fanout-bob' },
    charlie: { id: 'rim-fanout-charlie' }
  };
  const stores = {
    alice: new TestLocalMessageStore(),
    bob: new TestLocalMessageStore(),
    charlie: new TestLocalMessageStore()
  };
  const createRuntime = name => new RimSignalProtocolRuntime({
    getUser: () => users[name],
    messageStore: stores[name],
    relayFactory: ({ userId }) => new SupabaseSignalProtocolRelay({ client: backend.client(userId), userId }),
    onDecryptedMessage: (envelope, context) => stores[name].acceptIncoming(envelope, context),
    importSdk: async () => await import('@open-e2ee/signal-protocol-sdk'),
    importWebSqliteStore: async () => ({ webSqliteStore: async () => inMemoryStore() }),
    environment: { ...globalThis, isSecureContext: true, indexedDB: {}, crypto: globalThis.crypto }
  });
  const runtimes = Object.fromEntries(Object.keys(users).map(name => [name, createRuntime(name)]));
  t.after(async () => { await Promise.all(Object.values(runtimes).map(runtime => runtime.dispose())); });
  await Promise.all(Object.values(runtimes).map(runtime => runtime.startIncoming()));

  const members = ['rim-fanout-alice', 'rim-fanout-bob', 'rim-fanout-charlie'];
  const group = await runtimes.alice.sendGroup(members, 'encrypted private group message', {
    conversationId: 'rim-e2e-private-group',
    scopeType: 'group',
    clientMessageId: 'fanout-group-001'
  });
  assert.equal(group.acceptedRecipientCount, 2);
  assert.equal(group.failedRecipientCount, 0);
  const channel = await runtimes.alice.sendGroup(members, 'encrypted private channel publication', {
    conversationId: 'rim-e2e-private-channel',
    scopeType: 'private_channel',
    clientMessageId: 'fanout-channel-001'
  });
  assert.equal(channel.acceptedRecipientCount, 2);
  assert.equal(channel.failedRecipientCount, 0);

  for (const name of ['bob', 'charlie']) {
    await waitFor((async () => {
      for (let attempt = 0; attempt < 150; attempt += 1) {
        const rows = await stores[name].getConversation('rim-e2e-private-group');
        if (rows.length === 1) return rows[0];
        await delay(20);
      }
      throw new Error(`Group E2E delivery did not reach ${name}.`);
    })(), 5000);
    await waitFor((async () => {
      for (let attempt = 0; attempt < 150; attempt += 1) {
        const rows = await stores[name].getConversation('rim-e2e-private-channel');
        if (rows.length === 1) return rows[0];
        await delay(20);
      }
      throw new Error(`Private-channel E2E delivery did not reach ${name}.`);
    })(), 5000);
    assert.equal((await runtimes[name].getLocalConversation('rim-e2e-private-group'))[0].body, 'encrypted private group message');
    assert.equal((await runtimes[name].getLocalConversation('rim-e2e-private-channel'))[0].body, 'encrypted private channel publication');
  }
});


test('linked secondary device receives its own encrypted fan-out through the RIM Supabase relay adapter', async t => {
  const backend = new RelayBackend();
  const aliceUserId = 'rim-adapter-multi-alice';
  const bobUserId = 'rim-adapter-multi-bob';
  const aliceRelay = new SupabaseSignalProtocolRelay({ client: backend.client(aliceUserId), userId: aliceUserId });
  const bobPrimaryRelay = new SupabaseSignalProtocolRelay({ client: backend.client(bobUserId), userId: bobUserId });
  const bobSecondaryRelay = new SupabaseSignalProtocolRelay({ client: backend.client(bobUserId), userId: bobUserId });
  await aliceRelay.registerDevice(aliceUserId, { deviceId: 1, deviceType: 'web' });
  await bobPrimaryRelay.registerDevice(bobUserId, { deviceId: 1, deviceType: 'web' });
  await bobSecondaryRelay.registerDevice(bobUserId, { deviceId: 2, deviceType: 'mobile' });

  const aliceStorage = inMemoryStore();
  const bobPrimaryStorage = inMemoryStore();
  const bobSecondaryStorage = inMemoryStore();
  let primaryReceived;
  let secondaryReceived;
  let resolvePrimary;
  let resolveSecondary;
  const primaryPromise = new Promise(resolve => { resolvePrimary = resolve; });
  const secondaryPromise = new Promise(resolve => { resolveSecondary = resolve; });
  const alice = await createSignalProtocolClient({
    identity: { userId: aliceUserId }, deviceId: 1,
    adapters: { storage: aliceStorage, relay: aliceRelay },
    protocol: { postQuantum: 'required', braid: 'required' }
  });
  const bobPrimary = await createSignalProtocolClient({
    identity: { userId: bobUserId }, deviceId: 1,
    adapters: { storage: bobPrimaryStorage, relay: bobPrimaryRelay },
    protocol: { postQuantum: 'required', braid: 'required' },
    hooks: { onMessageDecrypted: async message => { console.log('[relay-test] primary decrypted', { senderId: message.senderId, messageType: message.messageType }); primaryReceived = message; resolvePrimary(message); } }
  });
  await Promise.all([alice.syncToServer(), bobPrimary.syncToServer()]);

  const aci = await bobPrimaryStorage.getIdentityKey('aci');
  assert.ok(aci?.dhKey?.privateKey, 'primary account identity must be available locally');
  await bobSecondaryStorage.storeIdentityKey(aci, 'aci');
  const pni = await bobPrimaryStorage.getIdentityKey('pni');
  if (pni) await bobSecondaryStorage.storeIdentityKey(pni, 'pni');

  const bobSecondary = await createSignalProtocolClient({
    identity: { userId: bobUserId }, deviceId: 2,
    adapters: { storage: bobSecondaryStorage, relay: bobSecondaryRelay },
    protocol: { postQuantum: 'required', braid: 'required' },
    hooks: { onMessageDecrypted: async message => { console.log('[relay-test] secondary decrypted', { senderId: message.senderId, messageType: message.messageType }); secondaryReceived = message; resolveSecondary(message); } }
  });
  t.after(async () => {
    await alice.stop?.(); await bobPrimary.stop?.(); await bobSecondary.stop?.();
    await alice.close?.(); await bobPrimary.close?.(); await bobSecondary.close?.();
    await aliceRelay.dispose(); await bobPrimaryRelay.dispose(); await bobSecondaryRelay.dispose();
  });
  await bobSecondary.syncToServer();
  bobPrimary.startRelaySubscription();
  bobSecondary.startRelaySubscription();

  const sent = await alice.send(bobUserId, 'RIM linked secondary-device encrypted delivery', { clientMessageId: 'adapter-multi-001' });
  await Promise.all([
    waitFor(primaryPromise, 10000),
    waitFor(secondaryPromise, 10000)
  ]);
  assert.equal(sent.recipientDeviceCount, 2);
  assert.equal(primaryReceived.content, 'RIM linked secondary-device encrypted delivery');
  assert.equal(secondaryReceived.content, 'RIM linked secondary-device encrypted delivery');
  const fanout = [...backend.envelopes.values()].filter(row => row.targetUserId === bobUserId);
  assert.equal(fanout.length, 0, 'both ciphertext envelopes should be acknowledged after successful local decryption');
});

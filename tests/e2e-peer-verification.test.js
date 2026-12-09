import test from 'node:test';
import assert from 'node:assert/strict';
import { RimSignalProtocolRuntime } from '../src/security/e2e/signal-protocol-runtime.js';
import { bindSignalProtocolRelayLifecycle } from '@open-e2ee/signal-protocol-sdk/client';

function createProductionRelayHub() {
  const subscribers = new Map();
  const relays = new Map();
  const key = (user, device) => `${user}:${device}`;
  const makeRelay = userId => {
    const listeners = new Set();
    const relay = {
      isProductionRelay: true,
      relayConnectionState: { state: 'stopped', since: Date.now() },
      setState(state) { relay.relayConnectionState = { state, since: Date.now() }; for (const fn of listeners) fn(relay.relayConnectionState); },
      subscribeRelayConnectionState(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      async getDevices() { return []; },
      async registerDevice(_user, device) { return device.deviceId; },
      setCurrentDevice() {}, async removeDevice() {},
      async provisionIdentityKey() {}, async rotateIdentityKey() {}, async getIdentityKey() { return null; },
      async uploadPreKeys() {}, async fetchPreKeyBundle() { return null; }, async getPreKeyCount() { return 0; },
      async getPreKeyInventory() { return {}; }, async clearStaleKemPreKeys() {}, async publishPlannedPreKeys() {},
      async getActiveDevices() { return []; }, async getEcSignedPreKeyMetadata() { return null; }, async getKemLastResortPreKeyMetadata() { return null; },
      async markDelivered() {},
      subscribe(owner, deviceId, callback) { const id = key(owner, deviceId); subscribers.set(id, callback); relay.setState('connected'); return () => subscribers.delete(id); },
      async send(envelope) {
        const delivered = { ...envelope, messageId: `m-${Math.random()}`, timestamp: Date.now() };
        const callback = subscribers.get(key(envelope.targetUserId, envelope.targetDeviceId || 1));
        if (callback) await callback(delivered);
        return { messageId: delivered.messageId, clientTimestamp: delivered.timestamp };
      }
    };
    relays.set(userId, relay);
    return relay;
  };
  return { makeRelay };
}


function makeVisibilityDocument() {
  let visibilityState = 'visible';
  const listeners = new Set();
  return {
    get visibilityState() { return visibilityState; },
    addEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.delete(listener);
    },
    setVisibility(next) {
      visibilityState = next;
      for (const listener of listeners) listener();
    }
  };
}

function makeEnvironment() {
  return {
    isSecureContext: true,
    indexedDB: { open() {} },
    crypto: {
      subtle: { digest: async () => new Uint8Array(32).buffer },
      randomUUID: (() => { let n = 0; return () => `nonce-${++n}`; })()
    }
  };
}

test('protocolReady remains false on relay connection and turns true only after encrypted challenge/ack exchange', async () => {
  const hub = createProductionRelayHub();
  const runtimes = new Map();
  const makeRuntime = userId => {
    let relay;
    const runtime = new RimSignalProtocolRuntime({
      getUser: () => ({ id: userId }), environment: makeEnvironment(),
      authorizePeerVerification: async ({ senderUserId, localUserId }) => Boolean(senderUserId && localUserId && senderUserId !== localUserId),
      relayFactory: async () => (relay = hub.makeRelay(userId)),
      importSdk: async () => ({ createSignalProtocolClient: async ({ hooks, adapters, identity }) => ({
        async syncToServer() {},
        startRelaySubscription() { relay.subscribe(identity.userId, identity.deviceId, message => hooks.onMessageDecrypted(message)); },
        async send(targetUserId, content) { return relay.send({ senderId: identity.userId, targetUserId, targetDeviceId: 1, content }); },
        async stopRelaySubscription() {}, async stop() {}, async close() {}
      }) }),
      importWebSqliteStore: async () => ({ webSqliteStore: async () => ({ close() {}, hasIdentityKey: async () => false }) }),
      messageStore: { put: async () => {}, getConversation: async () => [] }
    });
    runtimes.set(userId, runtime);
    return runtime;
  };
  const alice = makeRuntime('alice');
  const bob = makeRuntime('bob');
  try {
    await alice.startIncoming();
    await bob.startIncoming();
    assert.equal(alice.protocolReady, false);
    assert.equal(bob.protocolReady, false);
    const result = await alice.verifyScopeExchange({ type: 'direct', id: 'secret-chat-1' }, ['alice', 'bob'], { timeoutMs: 5000 });
    assert.equal(result.verified, true);
    assert.equal(result.verifiedPeerCount, 1);
    assert.equal(alice.protocolReady, true);
    assert.equal(bob.protocolReady, true);
    assert.equal(alice.state, 'relay-verified');
    assert.equal(bob.state, 'relay-verified');
    assert.equal(alice.isScopeVerified({ type: 'direct', id: 'secret-chat-1' }), true);
    // The responder finishes its incoming SDK callback after the initiator's
    // ACK promise resolves; wait one turn before asserting the responder state.
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(bob.isScopeVerified({ type: 'direct', id: 'secret-chat-1' }), true, 'the direct-chat responder verifies the same bidirectional scope after its encrypted ACK is accepted');
  } finally {
    await Promise.all([...runtimes.values()].map(runtime => runtime.dispose()));
  }
});

test('scope readiness is granted only after every peer exchange and never leaks across scopes', async () => {
  const runtime = new RimSignalProtocolRuntime({ getUser: () => ({ id: 'user-a' }) });
  const peers = [];
  runtime.verifyPeerExchange = async (peer, id, options) => { peers.push([peer, id, options.scopeType]); return { verified: true, peerUserId: peer }; };
  await runtime.verifyScopeExchange({ type: 'group', id: 'group-1' }, ['user-a', 'user-b', 'user-c']);
  assert.deepEqual(peers, [['user-b', 'group-1', 'group'], ['user-c', 'group-1', 'group']]);
  assert.equal(runtime.isScopeVerified({ type: 'group', id: 'group-1' }), true);
  assert.equal(runtime.isScopeVerified({ type: 'direct', id: 'group-1' }), false);
  assert.equal(runtime.isScopeVerified({ type: 'group', id: 'group-2' }), false);
  await runtime.stop();
  assert.equal(runtime.isScopeVerified({ type: 'group', id: 'group-1' }), false);
});

test('a group scope is not marked verified until every member completes the exchange', async t => {
  const hub = createProductionRelayHub();
  const runtimes = new Map();
  const makeRuntime = userId => {
    let relay;
    const runtime = new RimSignalProtocolRuntime({
      getUser: () => ({ id: userId }), environment: makeEnvironment(),
      authorizePeerVerification: async ({ senderUserId, localUserId }) => Boolean(senderUserId && localUserId && senderUserId !== localUserId),
      relayFactory: async () => (relay = hub.makeRelay(userId)),
      importSdk: async () => ({ createSignalProtocolClient: async ({ hooks, identity }) => ({
        async syncToServer() {},
        startRelaySubscription() { relay.subscribe(identity.userId, identity.deviceId, message => hooks.onMessageDecrypted(message)); },
        async send(targetUserId, content) { return relay.send({ senderId: identity.userId, targetUserId, targetDeviceId: 1, content }); },
        async stopRelaySubscription() {}, async stop() {}, async close() {}
      }) }),
      importWebSqliteStore: async () => ({ webSqliteStore: async () => ({ close() {}, hasIdentityKey: async () => false }) }),
      messageStore: { put: async () => {}, getConversation: async () => [] }
    });
    runtimes.set(userId, runtime);
    return runtime;
  };
  const alice = makeRuntime('alice');
  const bob = makeRuntime('bob');
  const charlie = makeRuntime('charlie');
  try {
    await Promise.all([alice.startIncoming(), bob.startIncoming(), charlie.startIncoming()]);
    await alice.verifyScopeExchange({ type: 'group', id: 'group-1' }, ['alice', 'bob', 'charlie'], { timeoutMs: 5000 });
    assert.equal(alice.isScopeVerified({ type: 'group', id: 'group-1' }), true);
    assert.equal(bob.protocolReady, true);
    assert.equal(bob.isScopeVerified({ type: 'group', id: 'group-1' }), false, 'one received challenge must not certify the whole group');
    await bob.verifyScopeExchange({ type: 'group', id: 'group-1' }, ['alice', 'bob', 'charlie'], { timeoutMs: 5000 });
    assert.equal(bob.isScopeVerified({ type: 'group', id: 'group-1' }), true);
  } finally {
    await Promise.all([...runtimes.values()].map(runtime => runtime.dispose()));
  }
});


test('incoming direct verification challenge is not acknowledged or trusted unless sender belongs to that exact scope', async () => {
  const hub = createProductionRelayHub();
  let aliceRelay;
  let bobRelay;
  const makeRuntime = (userId, authorizePeerVerification) => {
    let relay;
    const runtime = new RimSignalProtocolRuntime({
      getUser: () => ({ id: userId }), environment: makeEnvironment(), authorizePeerVerification,
      relayFactory: async () => (relay = hub.makeRelay(userId)),
      importSdk: async () => ({ createSignalProtocolClient: async ({ hooks, adapters, identity }) => ({
        async syncToServer() {},
        startRelaySubscription() { relay.subscribe(identity.userId, identity.deviceId, message => hooks.onMessageDecrypted(message)); },
        async send(targetUserId, content) { return relay.send({ senderId: identity.userId, targetUserId, targetDeviceId: 1, content }); },
        async stopRelaySubscription() {}, async stop() {}, async close() {}
      }) }),
      importWebSqliteStore: async () => ({ webSqliteStore: async () => ({ close() {}, hasIdentityKey: async () => false }) }),
      messageStore: { put: async () => {}, getConversation: async () => [] }
    });
    if (userId === 'alice') aliceRelay = relay;
    else bobRelay = relay;
    return runtime;
  };
  const alice = makeRuntime('alice', async () => true);
  const bob = makeRuntime('bob', async () => false);
  try {
    await Promise.all([alice.startIncoming(), bob.startIncoming()]);
    await assert.rejects(() => alice.verifyPeerExchange('bob', 'secret-chat-rejected', { timeoutMs: 1000 }), /Истекло время ожидания/);
    assert.equal(alice.isScopeVerified({ type: 'direct', id: 'secret-chat-rejected' }), false);
    assert.equal(bob.isScopeVerified({ type: 'direct', id: 'secret-chat-rejected' }), false);
  } finally {
    await Promise.all([alice.dispose(), bob.dispose()]);
  }
});


test('peer verification clears pending state and records a bounded category when encrypted challenge sending fails', async () => {
  const hub = createProductionRelayHub();
  const diagnostics = [];
  let relay;
  const runtime = new RimSignalProtocolRuntime({
    getUser: () => ({ id: 'alice' }),
    environment: makeEnvironment(),
    diagnostics: {
      record: async (event, options) => {
        diagnostics.push({ event, ...options });
        return true;
      }
    },
    relayFactory: async () => (relay = hub.makeRelay('alice')),
    importSdk: async () => ({
      createSignalProtocolClient: async ({ identity }) => ({
        async syncToServer() {},
        startRelaySubscription() {
          relay.subscribe(identity.userId, identity.deviceId, async () => {});
        },
        async send() {
          const error = new Error('relay transport unavailable');
          error.name = 'RelayTransportError';
          throw error;
        },
        async stopRelaySubscription() {},
        async stop() {},
        async close() {}
      })
    }),
    importWebSqliteStore: async () => ({
      webSqliteStore: async () => ({ close() {}, hasIdentityKey: async () => false })
    })
  });
  try {
    await runtime.startIncoming();
    await assert.rejects(() => runtime.verifyPeerExchange('bob', 'secret-chat-send-failure'), /relay transport unavailable/);
    assert.equal(runtime.pendingPeerVerifications.size, 0);
    const failures = diagnostics.filter(entry => entry.code === 'peer_verification_failed');
    assert.equal(failures.length, 1);
    assert.equal(failures[0].event, 'runtime_error');
    assert.deepEqual(failures[0].metadata, {
      scopeType: 'direct',
      failurePhase: 'send',
      errorName: 'RelayTransportError'
    });
  } finally {
    await runtime.dispose();
  }
});


test('prekeys rotate on relay reconnect and browser foreground resumes retained delivery', async () => {
  const hub = createProductionRelayHub();
  const document = makeVisibilityDocument();
  let relay;
  let rotateCalls = 0;
  let syncCalls = 0;
  let startCalls = 0;
  let stopCalls = 0;
  const runtime = new RimSignalProtocolRuntime({
    getUser: () => ({ id: 'alice' }),
    environment: { ...makeEnvironment(), document },
    importClientModule: async () => ({ bindSignalProtocolRelayLifecycle }),
    relayFactory: async () => (relay = hub.makeRelay('alice')),
    importSdk: async () => ({
      createSignalProtocolClient: async ({ identity }) => ({
        async syncToServer() { syncCalls += 1; },
        async rotatePreKeys() {
          rotateCalls += 1;
          return { signedRotated: false, kyberRotated: false, oneTimeReplenished: false, errors: [] };
        },
        async checkPreKeyStatus() {
          return { oneTimePreKeysRemaining: 99, needsReplenishment: false };
        },
        startRelaySubscription() {
          startCalls += 1;
          relay.subscribe(identity.userId, identity.deviceId, async () => {});
        },
        stopRelaySubscription() {
          stopCalls += 1;
          relay.setState('stopped');
        },
        async stop() {},
        async close() {}
      })
    }),
    importWebSqliteStore: async () => ({
      webSqliteStore: async () => ({ close() {}, hasIdentityKey: async () => false })
    })
  });
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));
  try {
    await runtime.startIncoming();
    assert.equal(rotateCalls, 1, 'startup rotates due signed and KEM prekeys');
    assert.equal(syncCalls, 1, 'startup publishes the initial public prekey inventory');
    assert.equal(startCalls, 1);

    relay.setState('reconnecting');
    relay.setState('connected');
    await flush();
    assert.equal(rotateCalls, 2, 'network reconnection runs prekey rotation');
    assert.equal(syncCalls, 2, 'network reconnection resynchronizes public prekeys');

    document.setVisibility('hidden');
    assert.equal(stopCalls, 1, 'background suspends the relay subscription');
    document.setVisibility('visible');
    await flush();
    assert.equal(startCalls, 2, 'foreground resumes the relay subscription');
    assert.equal(rotateCalls, 3, 'foreground recovery rotates any due prekeys');
    assert.equal(syncCalls, 3, 'foreground recovery republishes the public prekey inventory');
  } finally {
    await runtime.dispose();
  }
});

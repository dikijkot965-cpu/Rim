import test from 'node:test';
import assert from 'node:assert/strict';
import { OwnPresenceController } from '../src/application/own-presence-controller.js';

test('own presence touch requests a server-authoritative heartbeat for the signed-in session', async () => {
  const calls = [];
  const client = {
    async rpc(name) {
      calls.push(name);
      return { data: '2026-12-05T09:00:00.000Z', error: null };
    }
  };
  const controller = new OwnPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  await controller.touch();
  assert.deepEqual(calls, ['rim_touch_own_presence']);
  controller.dispose();
});

test('own presence touch does not request a heartbeat for hidden documents', async () => {
  let calls = 0;
  const controller = new OwnPresenceController({
    client: { async rpc() { calls += 1; return { data: null, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    documentRef: { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} }
  });
  await controller.touch();
  assert.equal(calls, 0);
  controller.dispose();
});

test('own presence uses a temporary legacy heartbeat only when the server RPC is missing', async () => {
  const warnings = [];
  const updates = [];
  const client = {
    async rpc(name) {
      assert.equal(name, 'rim_touch_own_presence');
      return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.rim_touch_own_presence in the schema cache' } };
    },
    from(table) {
      assert.equal(table, 'profiles');
      return {
        update(payload) { updates.push(payload); return this; },
        async eq(column, value) { assert.equal(column, 'id'); assert.equal(value, 'u1'); return { error: null }; }
      };
    }
  };
  const controller = new OwnPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    logger: { warn: (...args) => warnings.push(args) },
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  let rpcCalls = 0;
  const originalRpc = client.rpc.bind(client);
  client.rpc = async (...args) => { rpcCalls += 1; return originalRpc(...args); };
  await controller.touch();
  await controller.touch();
  assert.equal(rpcCalls, 1, 'a missing RPC is not retried on every heartbeat');
  assert.equal(updates.length, 2);
  assert.ok(Number.isFinite(Date.parse(updates[0].last_seen_at)));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], 'presence.own.touch.legacy_fallback_active');
  controller.dispose();
});

test('own presence does not use legacy fallback for non-missing RPC errors', async () => {
  const warnings = [];
  let directUpdates = 0;
  const controller = new OwnPresenceController({
    client: {
      async rpc() { return { data: null, error: { code: '42501', message: 'permission denied' } }; },
      from() { directUpdates += 1; throw new Error('legacy fallback must not run'); }
    },
    getUser: () => ({ id: 'u1' }),
    logger: { warn: (...args) => warnings.push(args) },
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  await controller.touch();
  assert.equal(directUpdates, 0);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], 'presence.own.touch.failed');
  controller.dispose();
});

test('own presence start and stop clear interval', () => {
  const controller = new OwnPresenceController({
    client: { from() { return { update() { return this; }, eq() { return Promise.resolve({ error: null }); } }; } },
    getUser: () => ({ id: 'u1' }),
    intervalMs: 60000,
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  controller.start();
  assert.ok(controller.timer);
  controller.stop();
  assert.equal(controller.timer, null);
  controller.dispose();
});

test('own presence retries immediately when the browser reports network recovery', async () => {
  const listeners = new Map();
  let calls = 0;
  const windowRef = {
    navigator: { onLine: false },
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: name => listeners.delete(name)
  };
  const controller = new OwnPresenceController({
    client: { async rpc() { calls += 1; return { data: null, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    windowRef,
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  controller.start();
  await Promise.resolve();
  assert.equal(calls, 0);
  windowRef.navigator.onLine = true;
  listeners.get('online')();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  controller.stop();
  assert.equal(listeners.has('online'), false);
  controller.dispose();
});


test('own presence start is idempotent for the browser online listener', () => {
  const added = [];
  const removed = [];
  const windowRef = {
    navigator: { onLine: false },
    addEventListener(name, handler) { added.push([name, handler]); },
    removeEventListener(name, handler) { removed.push([name, handler]); }
  };
  const controller = new OwnPresenceController({
    client: { async rpc() { return { data: null, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    windowRef,
    documentRef: null
  });
  controller.start();
  controller.start();
  assert.equal(added.filter(([name]) => name === 'online').length, 1);
  controller.stop();
  assert.equal(removed.filter(([name]) => name === 'online').length, 1);
  assert.equal(controller.timer, null);
  controller.dispose();
});

test('overlapping own-presence triggers coalesce into one retry after the active request', async () => {
  let releaseFirst;
  const calls = [];
  const controller = new OwnPresenceController({
    client: {
      rpc() {
        calls.push('rim_touch_own_presence');
        if (calls.length === 1) return new Promise(resolve => { releaseFirst = resolve; });
        return Promise.resolve({ data: null, error: null });
      }
    },
    getUser: () => ({ id: 'u1' }),
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });

  const first = controller.touch();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  await controller.touch();
  await controller.touch();
  releaseFirst({ data: null, error: null });
  await first;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 2);
  controller.dispose();
});

test('disposing during an in-flight heartbeat cancels its queued retry', async () => {
  let releaseFirst;
  let calls = 0;
  const controller = new OwnPresenceController({
    client: {
      rpc() {
        calls += 1;
        return new Promise(resolve => { releaseFirst = resolve; });
      }
    },
    getUser: () => ({ id: 'u1' }),
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });

  const first = controller.touch();
  await Promise.resolve();
  await controller.touch();
  controller.dispose();
  releaseFirst({ data: null, error: null });
  await first;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
});


test('stopping presence cancels a coalesced heartbeat retry', async () => {
  let releaseFirst;
  let calls = 0;
  const controller = new OwnPresenceController({
    client: {
      rpc() {
        calls += 1;
        return new Promise(resolve => { releaseFirst = resolve; });
      }
    },
    getUser: () => ({ id: 'u1' }),
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });

  const first = controller.touch();
  await Promise.resolve();
  await controller.touch();
  assert.equal(controller.pendingTouch, true);
  controller.stop();
  assert.equal(controller.pendingTouch, false);
  releaseFirst({ data: null, error: null });
  await first;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  controller.dispose();
});

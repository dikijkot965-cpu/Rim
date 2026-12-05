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

test('own presence touch reports a missing server migration without throwing', async () => {
  const warnings = [];
  const controller = new OwnPresenceController({
    client: { async rpc() { return { data: null, error: { message: 'function not found' } }; } },
    getUser: () => ({ id: 'u1' }),
    logger: { warn: (...args) => warnings.push(args) },
    documentRef: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  });
  await controller.touch();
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

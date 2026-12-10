import test from 'node:test';
import assert from 'node:assert/strict';
import { TypingPresenceController } from '../src/application/typing-presence-controller.js';

test('typing channel status updates the shared transport recovery indicator', async () => {
  let statusHandler = null;
  const transitions = [];
  const channel = {
    on() { return this; },
    subscribe(callback) { statusHandler = callback; return this; },
    send() { return Promise.resolve(); }
  };
  const client = {
    channel() { return channel; },
    async removeChannel() {},
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); }
      };
    }
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1' }),
    setStatus() {},
    connectionStatus: { markReconnecting: value => transitions.push(value) },
    documentRef: { getElementById() { return null; } }
  });

  await controller.bind({ id: 'conversation-1', type: 'group' });
  assert.equal(transitions.at(-1), true);
  statusHandler('SUBSCRIBED');
  assert.equal(transitions.at(-1), false);
  statusHandler('TIMED_OUT');
  assert.equal(transitions.at(-1), true);
  statusHandler('CHANNEL_ERROR');
  assert.equal(transitions.at(-1), true);
  statusHandler('SUBSCRIBED');
  assert.equal(transitions.at(-1), false);

  await controller.dispose();
});

test('late channel status callbacks are ignored after conversation unbind', async () => {
  let statusHandler = null;
  const transitions = [];
  const channel = {
    on() { return this; },
    subscribe(callback) { statusHandler = callback; return this; },
    send() { return Promise.resolve(); }
  };
  const client = {
    channel() { return channel; },
    async removeChannel() {},
    from() { return { select() { return this; }, eq() { return this; }, then(resolve) { return Promise.resolve({ data: [], error: null }).then(resolve); } }; }
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1' }),
    setStatus() {},
    connectionStatus: { markReconnecting: value => transitions.push(value) },
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'conversation-1', type: 'group' });
  await controller.unbind();
  const afterUnbind = transitions.length;
  assert.equal(transitions.at(-1), false);
  statusHandler('TIMED_OUT');
  assert.equal(transitions.length, afterUnbind);
  await controller.dispose();
});


test('unexpected CLOSED status keeps the active transport in reconnecting state', async () => {
  let statusHandler = null;
  const transitions = [];
  const channel = {
    on() { return this; },
    subscribe(callback) { statusHandler = callback; return this; },
    send() { return Promise.resolve(); }
  };
  const controller = new TypingPresenceController({
    client: { channel: () => channel, async removeChannel() {} },
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1' }),
    setStatus() {},
    connectionStatus: { markReconnecting: value => transitions.push(value) },
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'conversation-1', type: 'group' });
  statusHandler('SUBSCRIBED');
  statusHandler('CLOSED');
  assert.equal(transitions.at(-1), true);
  await controller.dispose();
});

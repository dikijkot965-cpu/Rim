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

test('switching conversations cancels the previous typing-idle timer', async () => {
  const channels = [];
  const inputHandlers = new Map();
  const input = {
    value: '',
    addEventListener: (name, handler) => inputHandlers.set(name, handler),
    removeEventListener: name => inputHandlers.delete(name)
  };
  const documentRef = { getElementById: id => id === 'messageInput' ? input : null };
  const client = {
    channel(name) {
      const sent = [];
      const channel = {
        name, sent,
        on() { return this; },
        subscribe() { return this; },
        send(payload) { sent.push(payload); return Promise.resolve(); }
      };
      channels.push(channel);
      return channel;
    },
    async removeChannel() {}
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1' }),
    documentRef
  });
  controller.bindInput();
  await controller.bind({ id: 'conversation-1', type: 'group' });
  input.value = 'typing';
  inputHandlers.get('input')();
  assert.ok(controller.localTypingTimer);
  assert.equal(channels[0].sent.length, 1);
  assert.equal(channels[0].sent[0].payload.is_typing, true);

  await controller.bind({ id: 'conversation-2', type: 'group' });
  assert.equal(controller.localTypingTimer, null);
  await new Promise(resolve => setTimeout(resolve, 1800));
  assert.equal(channels[1].sent.length, 0);
  assert.equal(channels[0].sent.length, 2);
  assert.equal(channels[0].sent[1].payload.is_typing, false);
  await controller.dispose();
});

test('first typing event is not throttled after switching to another conversation', async () => {
  const channels = [];
  const client = {
    channel(name) {
      const sent = [];
      const channel = {
        name, sent,
        on() { return this; },
        subscribe() { return this; },
        send(payload) { sent.push(payload); return Promise.resolve(); }
      };
      channels.push(channel);
      return channel;
    },
    async removeChannel() {}
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'user-1' }),
    documentRef: { getElementById() { return null; } }
  });

  await controller.bind({ id: 'conversation-1', type: 'group' });
  controller.sendTyping(true);
  assert.equal(channels[0].sent.length, 1);

  await controller.bind({ id: 'conversation-2', type: 'group' });
  controller.sendTyping(true);
  assert.equal(channels[1].sent.length, 1);
  assert.equal(channels[1].sent[0].payload.is_typing, true);
  await controller.dispose();
});

test('a late unbind cannot clear reconnecting state owned by a newer conversation bind', async () => {
  const transitions = [];
  const channels = [];
  let releaseRemoval;
  const removalGate = new Promise(resolve => { releaseRemoval = resolve; });
  let holdNextRemoval = false;
  const client = {
    channel(name) {
      const channel = {
        name,
        on() { return this; },
        subscribe() { return this; },
        send() { return Promise.resolve(); }
      };
      channels.push(channel);
      return channel;
    },
    removeChannel() {
      if (holdNextRemoval) {
        holdNextRemoval = false;
        return removalGate;
      }
      return Promise.resolve();
    }
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'user-1' }),
    connectionStatus: { markReconnecting: value => transitions.push(value) },
    documentRef: { getElementById() { return null; } }
  });

  await controller.bind({ id: 'conversation-1', type: 'group' });
  holdNextRemoval = true;
  const unbinding = controller.unbind();
  await controller.bind({ id: 'conversation-2', type: 'group' });
  assert.equal(transitions.at(-1), true);

  releaseRemoval();
  await unbinding;
  assert.equal(transitions.at(-1), true);
  await controller.dispose();
});

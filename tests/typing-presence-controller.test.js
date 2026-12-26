import test from 'node:test';
import assert from 'node:assert/strict';
import { TypingPresenceController } from '../src/application/typing-presence-controller.js';

function createClient() {
  const channels = [];
  return {
    channels,
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle() { return Promise.resolve({ data: { last_seen_at: '2026-01-01T00:00:00Z', show_online: true }, error: null }); },
        then(resolve, reject) {
          if (table === 'conversation_members') {
            return Promise.resolve({ data: [{ user_id: 'u1' }, { user_id: 'peer' }], error: null }).then(resolve, reject);
          }
          return Promise.resolve({ data: [], error: null }).then(resolve, reject);
        }
      };
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        on(type, filter, handler) { this.handlers.push({ type, filter, handler }); return this; },
        subscribe(cb) { if (typeof cb === 'function') cb('SUBSCRIBED'); return this; },
        send() { return Promise.resolve(); }
      };
      channels.push(ch);
      return ch;
    },
    async removeChannel(ch) {
      const index = channels.indexOf(ch);
      if (index >= 0) channels.splice(index, 1);
    }
  };
}

test('typing bind replaces previous conversation channel', async () => {
  const client = createClient();
  const statuses = [];
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c2' }),
    setStatus: text => statuses.push(text),
    documentRef: { getElementById() { return null; } }
  });

  await controller.bind({ id: 'c1', type: 'direct' });
  assert.equal(client.channels.length, 1);
  assert.match(client.channels[0].name, /rim-typing-c1/);

  await controller.bind({ id: 'c2', type: 'direct' });
  assert.equal(client.channels.length, 1);
  assert.match(client.channels[0].name, /rim-typing-c2/);
  await controller.dispose();
});

test('stale typing bind does not keep channel after newer bind starts', async () => {
  const client = createClient();
  let resolveMembers;
  const slowClient = {
    channels: client.channels,
    from(table) {
      if (table === 'conversation_members') {
        return {
          select() { return this; },
          eq() { return this; },
          then(resolve, reject) {
            return new Promise(r => { resolveMembers = () => resolve({ data: [{ user_id: 'u1' }, { user_id: 'peer' }], error: null }); }).then(resolve, reject);
          }
        };
      }
      return client.from(table);
    },
    channel: client.channel.bind(client),
    removeChannel: client.removeChannel.bind(client)
  };

  const controller = new TypingPresenceController({
    client: slowClient,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c2' }),
    setStatus: () => {},
    documentRef: { getElementById() { return null; } }
  });

  const first = controller.bind({ id: 'c1', type: 'direct' });
  const second = controller.bind({ id: 'c2', type: 'group' });
  resolveMembers?.();
  await Promise.all([first, second]);
  // only latest channel should remain
  assert.ok(client.channels.length <= 1);
  if (client.channels[0]) assert.match(client.channels[0].name, /rim-typing-c2/);
  await controller.dispose();
});

test('sendTyping throttles rapid true events', async () => {
  const client = createClient();
  const sent = [];
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    setStatus: () => {},
    documentRef: { getElementById() { return null; } },
    sendThrottleMs: 1000
  });
  await controller.bind({ id: 'c1', type: 'group' });
  const channel = client.channels[0];
  channel.send = payload => { sent.push(payload); return Promise.resolve(); };
  controller.sendTyping(true);
  controller.sendTyping(true);
  assert.equal(sent.length, 1);
  await controller.dispose();
});


test('typing channel setup failure releases the partial channel and clears reconnecting state', async () => {
  const removed = [];
  const statuses = [];
  const warnings = [];
  const partialChannel = {
    on() { throw new Error('Realtime subscription setup failed'); },
    subscribe() { return this; }
  };
  const client = {
    channel() { return partialChannel; },
    async removeChannel(channel) { removed.push(channel); }
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    setStatus() {},
    connectionStatus: { markReconnecting(value) { statuses.push(value); } },
    logger: { warn(event) { warnings.push(event); } },
    documentRef: { getElementById() { return null; } }
  });

  assert.equal(await controller.bind({ id: 'c1', type: 'group' }), false);
  assert.deepEqual(removed, [partialChannel]);
  assert.equal(controller.typingChannel, null);
  assert.equal(controller.activeConversationId, null);
  assert.deepEqual(statuses, [true, false]);
  assert.ok(warnings.includes('typing.channel.bind.failed'));
  await controller.dispose();
});

test('synchronous typing transport errors do not escape into the composer', async () => {
  const warnings = [];
  const client = createClient();
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    setStatus() {},
    logger: { warn(event) { warnings.push(event); } },
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  client.channels[0].send = () => { throw new Error('Realtime transport is unavailable'); };

  assert.doesNotThrow(() => controller.sendTyping(true));
  assert.ok(warnings.includes('typing.broadcast.failed'));
  await controller.dispose();
});


test('malformed Realtime typing payloads are ignored without changing the status', async () => {
  const client = createClient();
  const statuses = [];
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    setStatus: value => statuses.push(value),
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  const handler = client.channels[0].handlers[0].handler;
  assert.doesNotThrow(() => handler(null));
  assert.doesNotThrow(() => handler({ payload: null }));
  assert.doesNotThrow(() => handler({ payload: { user_id: 'u2', is_typing: 'yes' } }));
  assert.deepEqual(statuses.filter(Boolean), []);
  await controller.dispose();
});

test('typing input binding uses structural DOM capabilities instead of global constructors', async () => {
  const client = createClient();
  const listeners = new Map();
  const input = {
    value: 'hello',
    addEventListener(name, callback) { listeners.set(name, callback); },
    removeEventListener(name, callback) {
      if (listeners.get(name) === callback) listeners.delete(name);
    }
  };
  const controller = new TypingPresenceController({
    client,
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    setStatus() {},
    documentRef: { getElementById(id) { return id === 'messageInput' ? input : null; } }
  });
  assert.doesNotThrow(() => controller.bindInput());
  assert.equal(listeners.has('input'), true);
  assert.equal(listeners.has('blur'), true);
  await controller.dispose();
  assert.equal(listeners.size, 0);
});


test('binding an invalid or absent conversation releases the previous channel', async () => {
  const client = createClient();
  const controller = new TypingPresenceController({
    client, getUser: () => ({ id: 'u1' }), setStatus() {},
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  assert.equal(client.channels.length, 1);
  assert.equal(await controller.bind(null), false);
  assert.equal(client.channels.length, 0);
  assert.equal(controller.activeConversationId, null);
  assert.equal(controller.activeUserId, null);
  await controller.dispose();
});

test('same conversation is rebound after account identity changes', async () => {
  const client = createClient();
  let userId = 'u1';
  const sent = [];
  const statuses = [];
  const controller = new TypingPresenceController({
    client, getUser: () => ({ id: userId }), setStatus: value => statuses.push(value),
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  const oldChannel = client.channels[0];
  const oldHandler = oldChannel.handlers[0].handler;
  userId = 'u2';
  await controller.bind({ id: 'c1', type: 'group' });
  assert.equal(client.channels.length, 1);
  assert.notEqual(client.channels[0], oldChannel);
  oldHandler({ payload: { user_id: 'peer', is_typing: true } });
  assert.deepEqual(statuses.filter(Boolean), []);
  client.channels[0].send = payload => { sent.push(payload); return Promise.resolve(); };
  controller.sendTyping(true);
  assert.equal(sent[0].payload.user_id, 'u2');
  await controller.dispose();
});

test('malformed peer identities are ignored by typing broadcasts', async () => {
  const client = createClient();
  const statuses = [];
  const controller = new TypingPresenceController({
    client, getUser: () => ({ id: 'u1' }), setStatus: value => statuses.push(value),
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  const handler = client.channels[0].handlers[0].handler;
  handler({ payload: { user_id: {}, is_typing: true } });
  handler({ payload: { user_id: '', is_typing: true } });
  handler({ payload: { user_id: 'u1', is_typing: true } });
  assert.deepEqual(statuses.filter(Boolean), []);
  await controller.dispose();
});

test('typing input cleanup tolerates non-removable structural input nodes', async () => {
  const controller = new TypingPresenceController({
    getUser: () => ({ id: 'u1' }), setStatus() {},
    documentRef: { getElementById() { return { value: '', addEventListener() {} }; } }
  });
  assert.doesNotThrow(() => controller.bindInput());
  await assert.doesNotReject(controller.dispose());
});


test('binding fails closed when the realtime adapter cannot clean up channels', async () => {
  let created = false;
  const controller = new TypingPresenceController({
    client: { channel() { created = true; return createClient().channel('unused'); } },
    getUser: () => ({ id: 'u1' }), setStatus() {},
    documentRef: { getElementById() { return null; } }
  });
  assert.equal(await controller.bind({ id: 'c1', type: 'group' }), false);
  assert.equal(created, false);
  await controller.dispose();
});

test('typing channel must expose a send method before it is accepted', async () => {
  const removed = [];
  const controller = new TypingPresenceController({
    client: {
      channel() { return { on() { return this; }, subscribe() { return this; } }; },
      async removeChannel(channel) { removed.push(channel); }
    },
    getUser: () => ({ id: 'u1' }), setStatus() {},
    documentRef: { getElementById() { return null; } }
  });
  assert.equal(await controller.bind({ id: 'c1', type: 'group' }), false);
  assert.equal(removed.length, 1);
  assert.equal(controller.typingChannel, null);
  await controller.dispose();
});

test('unbind emits a final typing=false event and clears the peer status', async () => {
  const client = createClient();
  const statuses = [];
  const sent = [];
  const controller = new TypingPresenceController({
    client, getUser: () => ({ id: 'u1' }), setStatus: value => statuses.push(value),
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  client.channels[0].send = payload => { sent.push(payload); return Promise.resolve(); };
  controller.sendTyping(true);
  await controller.unbind();
  assert.equal(sent.at(-1).payload.is_typing, false);
  assert.equal(statuses.at(-1), '');
  assert.equal(client.channels.length, 0);
  await controller.dispose();
});


test('resolved Realtime transport failures are reported even when send does not reject', async () => {
  const warnings = [];
  const client = createClient();
  const controller = new TypingPresenceController({
    client, getUser: () => ({ id: 'u1' }), setStatus() {},
    logger: { warn(event, context) { warnings.push({ event, context }); } },
    documentRef: { getElementById() { return null; } }
  });
  await controller.bind({ id: 'c1', type: 'group' });
  client.channels[0].send = () => Promise.resolve('timed out');
  controller.sendTyping(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(warnings.some(row => row.event === 'typing.broadcast.failed' && row.context.status === 'timed out'));
  await controller.dispose();
});

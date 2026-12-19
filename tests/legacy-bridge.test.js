import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegacyBridge } from '../src/compatibility/legacy-bridge.js';

function makeContext(overrides = {}) {
  let activeConversation = { id: 'c1' };
  let replyTarget = null;
  let conversations = [{ id: 'c1' }];
  let messages = [{ id: '1' }];
  return {
    db: { from() {} },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => activeConversation,
    setActiveConversation: value => { activeConversation = value; },
    getConversations: () => conversations,
    setConversations: value => { conversations = value; },
    getMessages: () => messages,
    setMessages: value => { messages = value; },
    getReplyTarget: () => replyTarget,
    setReplyTarget: value => { replyTarget = value; },
    notify: () => {},
    ...overrides
  };
}

test('bridge forwards the complete runtime state contract without copying mutable state', () => {
  const bridge = createLegacyBridge(makeContext());
  bridge.setActiveConversation({ id: 'c2' });
  bridge.setReplyTarget({ id: 'm2' });
  bridge.setConversations([{ id: 'c2' }]);
  bridge.setMessages([{ id: '2' }]);
  assert.deepEqual(bridge.getActiveConversation(), { id: 'c2' });
  assert.deepEqual(bridge.getReplyTarget(), { id: 'm2' });
  assert.deepEqual(bridge.getConversations(), [{ id: 'c2' }]);
  assert.deepEqual(bridge.getMessages(), [{ id: '2' }]);
  assert.equal(Object.isFrozen(bridge), true);
});

test('bridge rejects every missing required runtime port', () => {
  const required = [
    'getUser', 'getActiveConversation', 'setActiveConversation',
    'getConversations', 'setConversations', 'getMessages', 'setMessages',
    'getReplyTarget', 'setReplyTarget', 'notify'
  ];
  for (const key of required) {
    const context = makeContext();
    delete context[key];
    assert.throws(() => createLegacyBridge(context), new RegExp(key));
  }
});

test('bridge rejects an incomplete database client before application composition', () => {
  assert.throws(() => createLegacyBridge(makeContext({ db: {} })), /Supabase client/);
  assert.throws(() => createLegacyBridge(makeContext({ db: null })), /Supabase client/);
});

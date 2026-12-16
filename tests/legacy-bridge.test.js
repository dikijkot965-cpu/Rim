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
    setReplyTarget: value => { replyTarget = value; },
    getReplyTarget: () => replyTarget,
    notify: () => {},
    ...overrides
  };
}

test('legacy bridge exposes and forwards the required conversation state ports', () => {
  const bridge = createLegacyBridge(makeContext());

  bridge.setActiveConversation({ id: 'c2' });
  bridge.setReplyTarget({ id: 'm2' });
  bridge.setConversations([{ id: 'c2' }]);
  bridge.setMessages([{ id: '2' }]);

  assert.deepEqual(bridge.getActiveConversation(), { id: 'c2' });
  assert.deepEqual(bridge.getReplyTarget(), { id: 'm2' });
  assert.deepEqual(bridge.getConversations(), [{ id: 'c2' }]);
  assert.deepEqual(bridge.getMessages(), [{ id: '2' }]);
});

test('legacy bridge rejects every missing state port instead of silently no-oping', () => {
  const required = [
    'getUser',
    'getActiveConversation',
    'setActiveConversation',
    'getConversations',
    'setConversations',
    'getMessages',
    'setMessages',
    'setReplyTarget'
  ];
  for (const key of required) {
    const context = makeContext();
    delete context[key];
    assert.throws(() => createLegacyBridge(context), new RegExp(key));
  }
});

test('legacy bridge still provides a harmless read fallback for optional reply target getter', () => {
  const context = makeContext();
  delete context.getReplyTarget;
  const bridge = createLegacyBridge(context);
  assert.equal(bridge.getReplyTarget(), null);
});

test('legacy bridge keeps notification fallback when no UI notifier is supplied', () => {
  const context = makeContext();
  delete context.notify;
  const bridge = createLegacyBridge(context);
  assert.equal(typeof bridge.notify, 'function');
});

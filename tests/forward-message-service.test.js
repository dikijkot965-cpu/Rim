import test from 'node:test';
import assert from 'node:assert/strict';
import { ForwardMessageService } from '../src/application/forward-message-service.js';

test('forward target selection uses escaped data attributes and delegated dispatch', () => {
  const messageId = 'm1\"><img src=x>';
  const conversationId = 'c2\"><img src=y>';
  let html = ''; let clickHandler = null; let forwarded = null;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new ForwardMessageService({
    client: {}, getUser: () => ({ id: 'u1' }),
    getMessages: () => [],
    getConversations: () => [{ id: conversationId, type: 'direct', other_profile: { display_name: 'Captain' } }],
    getActiveConversation: () => ({ id: 'c1' }),
    documentRef: document,
    showModal: value => { html = value; },
    windowRef: { document, rimForwardMessage: (message, conversation) => { forwarded = { message, conversation }; } }
  });
  service.chooseTarget(messageId);
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.match(html, /data-message-id="m1&quot;&gt;&lt;img src=x&gt;"/);
  assert.match(html, /data-conversation-id="c2&quot;&gt;&lt;img src=y&gt;"/);
  assert.equal(typeof clickHandler, 'function');
  clickHandler({ target: { closest: selector => selector === '[data-rim-forward-action]' ? { dataset: { rimForwardAction: 'choose', messageId, conversationId } } : null } });
  assert.deepEqual(forwarded, { message: messageId, conversation: conversationId });
});

function forwardHarness({ e2eScopeRepository = null } = {}) {
  let insertCalls = 0;
  const target = { id: 'target-group', type: 'group', is_private: true };
  const client = {
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        maybeSingle: async () => table === 'conversation_members'
          ? { data: { conversation_id: target.id }, error: null }
          : { data: target, error: null },
        insert() {
          if (table === 'chat_messages') insertCalls++;
          return { select() { return { single: async () => ({ data: { id: 'forwarded-1', conversation_id: target.id }, error: null }) }; } };
        }
      };
      return query;
    }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository,
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source-1', sender_id: 'u1', body: 'ordinary source message' }],
    getActiveConversation: () => ({ id: 'source-conversation', type: 'direct' }),
    notify: () => {}
  });
  return { service, getInsertCalls: () => insertCalls };
}

test('forward fails closed when E2E scope verification is unavailable', async () => {
  const { service, getInsertCalls } = forwardHarness();
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /проверить E2E целевой переписки/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward refuses pending E2E target before plaintext insert', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: true, pendingActivation: true } }) }
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /требует E2E/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward refuses malformed E2E scope result before plaintext insert', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: {} }) }
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /подтвердить режим E2E/i);
  assert.equal(getInsertCalls(), 0);
});


test('attachment metadata lookup errors abort and roll back a partially inserted forward', async () => {
  const calls = [];
  const target = { id: 'target-group', type: 'group', is_private: true };
  const client = {
    from(table) {
      const query = {
        select() { return query; }, eq() { return query; },
        maybeSingle: async () => table === 'conversation_members'
          ? { data: { conversation_id: target.id }, error: null }
          : { data: target, error: null },
        insert() {
          return { select() { return { single: async () => ({ data: { id: 'forwarded-2', conversation_id: target.id }, error: null }) }; } };
        },
        then(resolve) {
          resolve(table === 'chat_message_attachments'
            ? { data: null, error: new Error('attachment metadata unavailable') }
            : { data: null, error: null });
        },
        delete() { calls.push('delete:' + table); return query; }
      };
      return query;
    },
    storage: { from: () => ({ remove: async paths => { calls.push('remove:' + paths.length); return { error: null }; } }) }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false, pendingActivation: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source-1', sender_id: 'u1', body: 'forward body' }],
    notify: () => {}
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.ok(calls.includes('delete:chat_message_attachments'));
  assert.ok(calls.includes('delete:chat_messages'));
});

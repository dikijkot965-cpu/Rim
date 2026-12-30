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
  assert.match(result.error.message, /проверить E2E исходной переписки/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward refuses pending E2E target before plaintext insert', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async input => input.type === 'direct'
      ? { ok: true, value: { enabled: false } }
      : { ok: true, value: { enabled: true, pendingActivation: true } } }
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /требует E2E/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward refuses malformed E2E scope result before plaintext insert', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async input => input.type === 'direct'
      ? { ok: true, value: { enabled: false } }
      : { ok: true, value: {} } }
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /подтвердить режим E2E/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward picker provides a caption and keeps sender visible by default', () => {
  let html = '';
  const root = { addEventListener() {} };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new ForwardMessageService({
    client: {}, getUser: () => ({ id: 'u1' }), getMessages: () => [],
    getConversations: () => [{ id: 'c2', type: 'direct', other_profile: { display_name: 'Peer' } }],
    getActiveConversation: () => ({ id: 'c1' }), documentRef: document,
    showModal: value => { html = value; }, windowRef: { document }
  });
  service.chooseTarget('m1');
  assert.match(html, /id="rimForwardCaption"/);
  assert.match(html, /id="rimForwardHideSender"/);
  assert.match(html, /Имя автора сохраняется по умолчанию/);
  assert.match(html, /data-rim-forward-action="choose"/);
});

test('forward sends caption first and persists sender visibility preference', async () => {
  const insertedMessages = [];
  const target = { id: 'target-group', type: 'group', is_private: false };
  const client = {
    from(table) {
      if (table === 'conversation_members' || table === 'conversations') {
        const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => ({
          data: table === 'conversation_members' ? { conversation_id: target.id } : target, error: null
        }) };
        return query;
      }
      if (table === 'chat_messages') return {
        insert(payload) { insertedMessages.push(payload); return { select() { return { single: async () => ({ data: { id: 'forwarded-' + insertedMessages.length, conversation_id: target.id }, error: null }) }; } }; }
      };
      if (table === 'chat_message_attachments') return { select() { return { eq: async () => ({ data: [], error: null }) }; } };
      throw new Error('unexpected table ' + table);
    },
    storage: { from() { return { copy: async () => ({ error: null }), remove: async () => ({ error: null }) }; } }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source-1', sender_id: 'u2', body: 'Исходный текст' }],
    getActiveConversation: () => ({ id: 'source-conversation', type: 'direct' }),
    closeModal: () => {}, notify: () => {}, reloadMessages: async () => {}
  });
  const result = await service.forward('source-1', 'target-group', true, 'Мой комментарий');
  assert.equal(result.ok, true);
  assert.equal(insertedMessages.length, 2);
  assert.equal(insertedMessages[0].body, 'Мой комментарий');
  assert.equal(insertedMessages[1].body, 'Исходный текст');
  assert.equal(insertedMessages[1].forwarded_hide_sender, true);
  assert.equal(insertedMessages[1].forwarded_from_user_id, 'u2');
});


test('forward refuses E2E source scope before any plaintext destination insert', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async input => ({ ok: true, value: { enabled: input.type === 'direct' } }) }
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /исходная переписка требует E2E/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward refuses encrypted server rows even if legacy E2E flags are absent', async () => {
  const { service, getInsertCalls } = forwardHarness({
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) }
  });
  service.getMessages = () => [{ id: 'source-1', sender_id: 'u1', body: '', encryption_version: 1, encrypted_payload: 'ciphertext' }];
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Пересылка E2E-сообщений/i);
  assert.equal(getInsertCalls(), 0);
});

test('forward picker replaces delegated listeners on repeated opens and disposes them', () => {
  const listeners = new Map();
  const root = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); }
  };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new ForwardMessageService({
    client: {}, getUser: () => ({ id: 'u1' }), getMessages: () => [],
    getConversations: () => [{ id: 'c2', type: 'direct' }],
    getActiveConversation: () => ({ id: 'c1' }),
    documentRef: document, showModal: () => {}, windowRef: { document }
  });
  service.chooseTarget('m1');
  service.chooseTarget('m1');
  assert.equal(listeners.size, 2);
  assert.equal(typeof listeners.get('click'), 'function');
  assert.equal(typeof listeners.get('input'), 'function');
  service.dispose();
  assert.equal(listeners.size, 0);
});


test('partial forward rollback tombstones the message and delegates attachment metadata cleanup to the database trigger', async () => {
  const calls = [];
  const target = { id: 'target-group', type: 'group', is_private: false };
  const client = {
    from(table) {
      if (table === 'conversation_members' || table === 'conversations') {
        const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => ({
          data: table === 'conversation_members' ? { conversation_id: target.id } : target, error: null
        }) };
        return query;
      }
      if (table === 'chat_messages') return {
        insert() { return { select() { return { single: async () => ({ data: { id: 'forwarded-rollback', conversation_id: target.id }, error: null }) }; } }; },
        update(value) {
          calls.push(['message-update', value]);
          const query = { eq() { return query; }, select() { return query; }, maybeSingle: async () => ({ data: { id: 'forwarded-rollback' }, error: null }) };
          return query;
        }
      };
      if (table === 'chat_message_attachments') return {
        select() { return { eq: async () => ({ data: null, error: new Error('attachment metadata read failed') }) }; },
        delete() { return { eq: async (_key, value) => { calls.push(['attachment-delete', value]); return { error: null }; } }; }
      };
      throw new Error('unexpected table ' + table);
    },
    storage: { from() { return { copy: async () => ({ error: null }), remove: async () => ({ error: null }) }; } }
  };
  const service = new ForwardMessageService({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'source-1', sender_id: 'u2', body: 'Исходный текст' }],
    getActiveConversation: () => ({ id: 'source-conversation', type: 'direct' }),
    notify: () => {}
  });
  const result = await service.forward('source-1', 'target-group');
  assert.equal(result.ok, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'message-update');
  assert.ok(calls[0][1].deleted_at, 'rollback must request a soft delete');
});

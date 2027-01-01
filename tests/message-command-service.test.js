import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { decryptE2EMedia } from '../src/security/e2e/media-crypto.js';
globalThis.crypto ||= webcrypto;
import { MessageCommandService } from '../src/application/message-command-service.js';
import { Ok, Err } from '../src/core/result.js';

function fixture(overrides = {}) {
  const state = {
    user: { id: 'user-1' }, conversation: { id: 'conversation-1', type: 'group', is_private: false },
    reply: { id: 'reply-1' }, topic: 'topic-1', messages: [{ id: 'm1', conversation_id: 'conversation-1', body: 'original' }], inserted: [], updated: [], removed: [],
    reloads: 0, cleared: 0, notices: [], uploads: [], removals: [], pushes: [], reacted: [], reactionRefreshes: 0, allow: true
  };
  const repository = {
    async insert(payload) { state.inserted.push(payload); return overrides.insert ? overrides.insert(payload, state) : Ok({ id: `m-${state.inserted.length}`, ...payload }); },
    async getByClientMessageId(clientMessageId, senderId, conversationId) {
      state.lookups = (state.lookups || []).concat([{ clientMessageId, senderId, conversationId }]);
      return overrides.getByClientMessageId
        ? overrides.getByClientMessageId(clientMessageId, senderId, conversationId, state)
        : Ok(null);
    },
    async update(id, userId, body, conversationId) { state.updated.push({ id, userId, body, conversationId }); return overrides.update ? overrides.update(id, userId, body) : Ok({ id, body }); },
    async remove(id, userId, conversationId) { state.removed.push({ id, userId, conversationId }); return overrides.remove ? overrides.remove(id, userId) : Ok({ id }); },
    async react(payload) { state.reacted.push(payload); return overrides.react ? overrides.react(payload, state) : Ok({ active: true, emoji: payload.emoji }); }
  };
  const storage = { from(bucket) { assert.equal(bucket, 'chat-files'); return {
    async upload(path, file, options) { state.uploads.push({ path, file, options }); return overrides.upload ? overrides.upload(path, file, options) : { error: null }; },
    async remove(paths) { state.removals.push(paths); return overrides.cleanup ? overrides.cleanup(paths) : { error: null }; }
  }; } };
  const service = new MessageCommandService({
    repository, storage, getUser: () => state.user, getConversation: () => state.conversation,
    getReplyTarget: () => state.reply, getTopicId: () => state.topic, getMessages: () => state.messages,
    canSend: overrides.canSend || (async () => state.allow),
    e2eScopeRepository: Object.hasOwn(overrides, 'e2eScopeRepository') ? overrides.e2eScopeRepository : { getScope: async () => Ok({ enabled: false, readiness: { ready: false } }) },
    e2eRuntime: overrides.e2eRuntime || null,
    e2eEncryptedMediaStorageEnabled: overrides.e2eEncryptedMediaStorageEnabled === true,
    prepareImage: overrides.prepareImage || (async file => file),
    applyLocal: overrides.applyLocal || null,
    notify: value => state.notices.push(value),
    notifyPush: message => { state.pushes.push(message); overrides.notifyPush?.(message, state); },
    reload: async () => { state.reloads++; },
    refreshReactions: overrides.refreshReactions ? async () => { state.reactionRefreshes++; await overrides.refreshReactions(state); } : null,
    clearReply: () => { state.cleared++; }
  });
  return { service, state };
}

test('text send validates content and 4000-character database limit', async () => {
  const { service, state } = fixture();
  assert.equal((await service.sendText('   ')).ok, false);
  assert.equal((await service.sendText('x'.repeat(4001))).ok, false);
  assert.equal(state.inserted.length, 0);
});

test('text send persists sender, conversation, reply and topic then refreshes', async () => {
  const { service, state } = fixture();
  const result = await service.sendText('  Привет  ');
  assert.equal(result.ok, true);
  const { client_message_id, ...insertedPayload } = state.inserted[0];
  assert.deepEqual(insertedPayload, { conversation_id: 'conversation-1', sender_id: 'user-1', body: 'Привет', reply_to_message_id: 'reply-1', topic_id: 'topic-1' });
  assert.match(client_message_id, /^[0-9a-f-]{36}$/i);
  assert.equal(state.cleared, 1);
  assert.equal(state.reloads, 1);
});

test('send is protected from concurrent duplicate submissions', async () => {
  let release;
  const { service, state } = fixture({ insert: () => new Promise(resolve => { release = () => resolve(Ok({ id: 'm1' })); }) });
  const first = service.sendText('hello');
  await Promise.resolve(); await Promise.resolve();
  const second = await service.sendText('hello');
  assert.equal(second.ok, false);
  assert.match(second.error.message, /уже выполняется/i);
  release();
  assert.equal((await first).ok, true);
  assert.equal(state.inserted.length, 1);
});

test('blocked or unavailable direct-send preflight fails closed', async () => {
  const { service, state } = fixture(); state.allow = new Error('blocked');
  const result = await service.sendText('hello');
  assert.equal(result.ok, false);
  assert.equal(state.inserted.length, 0);
});

test('sticker send persists stable ID, reply and topic then clears the reply', async () => {
  const { service, state } = fixture();
  const result = await service.sendSticker('⚜', { clientMessageId: 'sticker-id-1' });
  assert.equal(result.ok, true);
  assert.equal(state.inserted[0].sticker_id, '⚜');
  assert.equal(state.inserted[0].client_message_id, 'sticker-id-1');
  assert.equal(state.inserted[0].reply_to_message_id, 'reply-1');
  assert.equal(state.inserted[0].topic_id, 'topic-1');
  assert.equal(state.cleared, 1);
});

test('image send validates MIME and size before storage access', async () => {
  const { service, state } = fixture();
  assert.equal((await service.sendImage({ type: 'image/svg+xml', size: 10, name: 'x.svg' })).ok, false);
  assert.equal((await service.sendImage({ type: 'image/png', size: 5 * 1024 * 1024 + 1, name: 'x.png' })).ok, false);
  assert.equal(state.uploads.length, 0);
});

test('image send uploads a MIME-derived safe extension and inserts matching path', async () => {
  const { service, state } = fixture();
  const file = { type: 'image/jpeg', size: 100, name: '../../fake.png' };
  const result = await service.sendImage(file, { clientMessageId: 'image-id-1' });
  assert.equal(result.ok, true);
  assert.equal(state.uploads[0].path, 'user-1/conversation-1/image-id-1.jpg');
  assert.equal(state.inserted[0].image_path, state.uploads[0].path);
  assert.equal(state.inserted[0].client_message_id, 'image-id-1');
  assert.equal(state.inserted[0].reply_to_message_id, 'reply-1');
  assert.equal(state.uploads[0].options.upsert, false);
  assert.equal(state.cleared, 1);
  assert.equal(state.reloads, 1);
});

test('chat image upload uses the metadata-stripped image returned by the processor', async () => {
  const sanitized = new Blob(['sanitized-image'], { type: 'image/png' });
  let processed = 0;
  const { service, state } = fixture({
    prepareImage: async file => {
      processed += 1;
      assert.equal(file.type, 'image/png');
      return sanitized;
    }
  });
  const original = { type: 'image/png', size: 100, name: 'camera-photo.png' };
  const result = await service.sendImage(original, { clientMessageId: 'image-sanitized-1' });
  assert.equal(result.ok, true);
  assert.equal(processed, 1);
  assert.equal(state.uploads[0].file, sanitized);
  assert.equal(state.uploads[0].options.contentType, 'image/png');
});

test('image retry reuses the same client ID and storage path for the same file object', async () => {
  let attempts = 0;
  const { service, state } = fixture({
    insert: async payload => {
      attempts += 1;
      return attempts === 1 ? Err(new Error('network timeout')) : Ok({ id: 'm-image-retry', ...payload });
    }
  });
  const file = { type: 'image/png', size: 100, name: 'retry.png' };
  const first = await service.sendImage(file);
  assert.equal(first.ok, false);
  const second = await service.sendImage(file);
  assert.equal(second.ok, true);
  assert.equal(state.inserted[0].client_message_id, state.inserted[1].client_message_id);
  assert.equal(state.inserted[0].image_path, state.inserted[1].image_path);
  assert.equal(state.uploads[0].path, state.uploads[1].path);
});

test('image send reconciles a committed message after timeout before deleting its upload', async () => {
  const { service, state } = fixture({
    insert: async payload => Err(Object.assign(new Error('request timed out'), { code: 'TIMEOUT' })),
    getByClientMessageId: async (clientMessageId, senderId, conversationId, current) => Ok({
      id: 'm-image-accepted', sender_id: senderId, conversation_id: conversationId,
      client_message_id: clientMessageId, image_path: current.uploads[0].path
    })
  });
  const file = { type: 'image/png', size: 100, name: 'accepted.png' };
  const result = await service.sendImage(file);
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'm-image-accepted');
  assert.equal(state.lookups.length, 1);
  assert.equal(state.removals.length, 0, 'accepted media must never be deleted');
  assert.equal(state.pushes.length, 1);
  assert.equal(state.reloads, 1);
});

test('image send preserves upload when timeout reconciliation is inconclusive', async () => {
  const { service, state } = fixture({
    insert: async () => Err(Object.assign(new Error('request timed out'), { code: 'TIMEOUT' })),
    getByClientMessageId: async () => Err(new Error('read timed out'))
  });
  const result = await service.sendImage({ type: 'image/png', size: 100, name: 'uncertain.png' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Результат отправки пока неизвестен/);
  assert.equal(state.removals.length, 0, 'do not delete a file while message acceptance is unknown');
  assert.equal(state.uploads.length, 1);
});

test('send locks are scoped to a conversation instead of the whole application', async () => {
  let release;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const { service, state } = fixture({
    insert: async payload => {
      if (payload.body === 'slow message') {
        markStarted();
        return new Promise(resolve => { release = () => resolve(Ok({ id: 'm-slow', ...payload })); });
      }
      return Ok({ id: 'm-other', ...payload });
    }
  });
  const first = service.sendText('slow message');
  await started;
  state.conversation = { id: 'conversation-2', type: 'group', is_private: false };
  const second = await service.sendSticker('⚜', { clientMessageId: 'sticker-other-chat' });
  assert.equal(second.ok, true);
  release();
  assert.equal((await first).ok, true);
});

test('online plaintext sends carry a caller-stable client_message_id', async () => {
  const { service, state } = fixture();
  const result = await service.sendText('Привет', { clientMessageId: 'stable-online-send-1' });
  assert.equal(result.ok, true);
  assert.equal(state.inserted[0].client_message_id, 'stable-online-send-1');
});

test('E2E image send fails closed before Storage upload until the server policy is enabled', async () => {
  const e2eScopeRepository = {
    async getScope() {
      return Ok({ enabled: true, memberUserIds: ['user-2'], readiness: { ready: true, transportReady: true, missingUserIds: [] } });
    }
  };
  const e2eRuntime = { isTransportReady: () => true, async sendGroup() { throw new Error('must not send'); } };
  const { service, state } = fixture({ e2eRuntime, e2eScopeRepository });
  const result = await service.sendImage({
    type: 'image/png', size: 3, name: 'secret.png',
    async arrayBuffer() { return new Uint8Array([1, 2, 3]).buffer; }
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Storage RLS-защиты/i);
  assert.equal(state.uploads.length, 0);
  assert.equal(state.inserted.length, 0);
});

test('E2E image send uploads ciphertext and delivers its key only inside the Signal payload', async () => {
  const original = new Uint8Array([11, 22, 33, 44, 55, 66]);
  let sentOptions = null;
  const e2eRuntime = {
    isTransportReady: () => true,
    async sendGroup(_members, body, options) {
      assert.equal(body, '');
      sentOptions = options;
      return {
        messageId: `user-1:${options.clientMessageId}`,
        localPersisted: true,
        localMessage: {
          messageId: `user-1:${options.clientMessageId}`,
          timestamp: Date.now(),
          media: options.media,
          body: ''
        },
        failedRecipientCount: 0
      };
    },
    async getLocalConversation() { return []; }
  };
  const e2eScopeRepository = {
    async getScope() {
      return Ok({
        enabled: true,
        memberUserIds: ['user-2', 'user-3'],
        readiness: { ready: true, transportReady: true, missingUserIds: [] }
      });
    }
  };
  const { service, state } = fixture({ e2eRuntime, e2eScopeRepository, e2eEncryptedMediaStorageEnabled: true });
  state.conversation.is_private = true;
  const file = {
    type: 'image/png', size: original.length, name: 'secret.png',
    async arrayBuffer() { return original.slice().buffer; }
  };
  const result = await service.sendImage(file);
  assert.equal(result.ok, true);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.uploads.length, 1);
  assert.match(state.uploads[0].path, /^user-1\/conversation-1\/e2e\/[A-Za-z0-9_-]+\.bin$/);
  assert.equal(state.uploads[0].options.contentType, 'application/octet-stream');
  assert.equal(state.uploads[0].options.upsert, false);
  assert.equal(sentOptions.media.path, state.uploads[0].path);
  assert.equal(sentOptions.media.messageId, sentOptions.clientMessageId);
  const ciphertext = new Uint8Array(await state.uploads[0].file.arrayBuffer());
  assert.notDeepEqual(ciphertext, original);
  const decrypted = await decryptE2EMedia(ciphertext, sentOptions.media, {
    userId: 'user-1', conversationId: 'conversation-1',
    messageId: sentOptions.clientMessageId, cryptoRef: webcrypto
  });
  assert.deepEqual(decrypted.bytes, original);
  assert.equal(result.value._rimE2EMedia.path, state.uploads[0].path);
  assert.equal(state.removals.length, 0);
});

test('failed E2E media delivery removes only its newly uploaded ciphertext object', async () => {
  const e2eRuntime = {
    isTransportReady: () => true,
    async sendGroup() { throw new Error('Signal send rejected'); }
  };
  const e2eScopeRepository = {
    async getScope() {
      return Ok({
        enabled: true,
        memberUserIds: ['user-2'],
        readiness: { ready: true, transportReady: true, missingUserIds: [] }
      });
    }
  };
  const { service, state } = fixture({ e2eRuntime, e2eScopeRepository, e2eEncryptedMediaStorageEnabled: true });
  const result = await service.sendImage({
    type: 'image/jpeg', size: 3, name: 'image.jpg',
    async arrayBuffer() { return new Uint8Array([1, 2, 3]).buffer; }
  });
  assert.equal(result.ok, false);
  assert.equal(state.uploads.length, 1);
  assert.deepEqual(state.removals, [[state.uploads[0].path]]);
  assert.equal(state.inserted.length, 0);
});

test('failed image message insert attempts to remove only the newly uploaded object', async () => {
  const { service, state } = fixture({ insert: async () => Err(new Error('insert denied')) });
  const result = await service.sendImage({ type: 'image/png', size: 100, name: 'x.png' });
  assert.equal(result.ok, false);
  assert.equal(state.removals.length, 1);
  assert.equal(state.removals[0][0], state.uploads[0].path);
});

test('edit and delete are scoped to the current authenticated user', async () => {
  const { service, state } = fixture();
  assert.equal((await service.edit('m1', 'edited')).ok, true);
  assert.equal((await service.remove('m1')).ok, true);
  assert.deepEqual(state.updated[0], { id: 'm1', userId: 'user-1', body: 'edited', conversationId: 'conversation-1' });
  assert.deepEqual(state.removed[0], { id: 'm1', userId: 'user-1', conversationId: 'conversation-1' });
});

test('edit and delete reject messages outside the active conversation', async () => {
  const { service, state } = fixture();
  state.messages = [{ id: 'other', conversation_id: 'conversation-2' }];
  assert.equal((await service.edit('other', 'x')).ok, false);
  assert.equal((await service.remove('other')).ok, false);
  assert.equal(state.updated.length, 0);
  assert.equal(state.removed.length, 0);
});

test('refresh failure after a successful insert does not report the send as failed', async () => {
  const { service } = fixture();
  service.reload = async () => { throw new Error('render failed'); };
  const result = await service.sendText('committed');
  assert.equal(result.ok, true);
});

test('successful mutation does not reload a different conversation after navigation', async () => {
  let state;
  const { service, state: local } = fixture({ insert: async (_payload) => { local.conversation = { id: 'conversation-2', type: 'group' }; return Ok({ id: 'm1' }); } });
  state = local;
  const result = await service.sendText('hello');
  assert.equal(result.ok, true);
  assert.equal(state.reloads, 0);
  assert.equal(state.cleared, 0);
});


test('E2E-required direct scope blocks legacy plaintext insertion while protocol is not ready', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = {
    async getScope() {
      return Ok({ enabled: true, readiness: { ready: false, reason: 'E2E-протокол ещё не готов.' } });
    }
  };
  const result = await service.sendText('секретное сообщение');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /E2E-протокол ещё не готов/);
  assert.equal(state.inserted.length, 0);
});

test('pending private group blocks plaintext sends, attachments and offline queueing', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'pending-group', type: 'group', is_private: true };
  service.e2eScopeRepository = {
    async getScope() {
      return Ok({
        enabled: true,
        pendingActivation: true,
        readiness: { ready: false, transportReady: false, reason: 'E2E setup pending; plaintext sending is blocked.' }
      });
    }
  };

  const textResult = await service.sendText('do not store as plaintext');
  assert.equal(textResult.ok, false);
  assert.match(textResult.error.message, /plaintext sending is blocked/i);
  assert.equal(state.inserted.length, 0);

  const imageResult = await service.sendImage({ type: 'image/png', size: 100, name: 'pending.png' });
  assert.equal(imageResult.ok, false);
  assert.equal(state.uploads.length, 0);

  const queueResult = await service.canQueuePlaintextOutbox();
  assert.equal(queueResult.ok, false);
  assert.match(queueResult.error.message, /E2E/i);
});

test('malformed E2E scope result blocks plaintext sends', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-malformed-scope', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Ok({}); } };
  const result = await service.sendText('must not fall through');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /не удалось подтвердить режим E2E/i);
  assert.equal(state.inserted.length, 0);
});

test('missing E2E scope repository blocks direct and group plaintext sends', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-no-scope', type: 'direct' };
  service.e2eScopeRepository = null;
  const result = await service.sendText('must not fall through');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /проверка режима переписки недоступна/i);
  assert.equal(state.inserted.length, 0);
});

test('outbox retry with unknown conversation type fails closed', async () => {
  const { service, state } = fixture();
  const result = await service.sendText('queued message', {
    fromOutbox: true,
    conversationId: 'unknown-conversation',
    expectedUserId: 'user-1'
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /тип переписки/i);
  assert.equal(state.inserted.length, 0);
});

test('E2E scope lookup errors block plaintext direct-message fallback', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Err(new Error('scope lookup unavailable')); } };
  const result = await service.sendText('do not leak');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /scope lookup unavailable/);
  assert.equal(state.inserted.length, 0);
});

test('legacy direct conversations remain compatible when E2E mode is off', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Ok({ enabled: false, readiness: { ready: false } }); } };
  const result = await service.sendText('обычное сообщение');
  assert.equal(result.ok, true);
  assert.equal(state.inserted.length, 1);
  assert.equal(state.inserted[0].body, 'обычное сообщение');
});

test('outbox retry cannot leak plaintext into an E2E-required direct scope', async () => {
  const { service, state } = fixture();
  service.e2eScopeRepository = { async getScope() { return Ok({ enabled: true, readiness: { ready: false, reason: 'E2E scope required.' } }); } };
  const result = await service.sendText('queued secret', { fromOutbox: true, conversationId: 'direct-1', conversationType: 'direct', expectedUserId: 'user-1' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /E2E scope required/);
  assert.equal(state.inserted.length, 0);
});

test('required direct scope routes through E2E runtime and never inserts plaintext', async () => {
  const state = { inserted: [], local: [{ messageId: 'e2e-1', body: 'secret', timestamp: 1700000000000, replyTo: 'reply-1' }], applied: [], pushes: [] };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plain-1' }); } },
    getUser: () => ({ id: 'user-a' }), getConversation: () => ({ id: 'direct-1', type: 'direct' }),
    getReplyTarget: () => ({ id: 'reply-1' }), getMessages: () => [],
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, readiness: { ready: true }, peerUserId: 'user-b' }) },
    e2eRuntime: {
      sendDirect: async (peer, body, options) => {
        assert.equal(peer, 'user-b'); assert.equal(body, 'secret');
        assert.equal(options.conversationId, 'direct-1'); assert.equal(options.replyTo, 'reply-1');
        return { messageId: 'e2e-1' };
      },
      getLocalConversation: async () => state.local
    },
    applyLocal: async message => state.applied.push(message),
    notifyPush: message => state.pushes.push(message),
    clearReply: () => {}
  });
  const result = await service.sendText('secret');
  assert.equal(result.ok, true);
  assert.equal(result.value._rimE2E, true);
  assert.equal(result.value._rimLocalOnly, true);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.applied.length, 1);
  assert.equal(state.pushes.length, 1);
  assert.equal(state.pushes[0]._rimE2E, true);
  assert.equal(state.pushes[0].conversation_id, 'direct-1');
  assert.equal(state.pushes[0].body, 'secret'); // local callback receives the object; composition serializes only opaque IDs.
});

test('required direct scope with unready protocol fails closed without plaintext fallback', async () => {
  const inserted = [];
  const service = new MessageCommandService({
    repository: { insert: async payload => { inserted.push(payload); return Ok({ id: 'plain-1' }); } },
    getUser: () => ({ id: 'user-a' }), getConversation: () => ({ id: 'direct-1', type: 'direct' }),
    getReplyTarget: () => null, getMessages: () => [],
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, readiness: { ready: false, reason: 'protocol pending' } }) }
  });
  const result = await service.sendText('secret');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /protocol pending/);
  assert.equal(inserted.length, 0);
});

test('required direct scope blocks sticker and image plaintext paths before upload or insert', async () => {
  const inserted = []; const uploaded = [];
  const service = new MessageCommandService({
    repository: { insert: async payload => { inserted.push(payload); return Ok({ id: 'plain' }); } },
    storage: { from: () => ({ upload: async (...args) => { uploaded.push(args); return { error: null }; } }) },
    getUser: () => ({ id: 'user-a' }), getConversation: () => ({ id: 'direct-1', type: 'direct' }),
    getReplyTarget: () => null, getTopicId: () => null,
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, readiness: { ready: false, reason: 'E2E required' } }) }
  });
  assert.equal((await service.sendSticker('⚜')).ok, false);
  assert.equal((await service.sendImage({ type: 'image/png', size: 10, name: 'a.png' })).ok, false);
  assert.equal(inserted.length, 0);
  assert.equal(uploaded.length, 0);
});

test('local E2E messages cannot be edited, deleted or reacted to through legacy APIs', async () => {
  const local = { id: 'e2e-1', conversation_id: 'conversation-1', _rimE2E: true, _rimLocalOnly: true, body: 'secret' };
  const { service, state } = fixture();
  service.getMessages = () => [local];
  assert.equal((await service.edit('e2e-1', 'changed')).ok, false);
  assert.equal((await service.remove('e2e-1')).ok, false);
  assert.equal((await service.react('e2e-1', '👍')).ok, false);
  assert.equal(state.updated.length, 0);
  assert.equal(state.removed.length, 0);
});

test('private E2E-required group blocks legacy plaintext text path', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'private-group-1', type: 'group', is_private: true };
  service.e2eScopeRepository = {
    async getScope(scope) {
      assert.deepEqual(scope, { type: 'group', id: 'private-group-1', is_private: true });
      return Ok({ enabled: true, readiness: { ready: false, reason: 'E2E group protocol pending' } });
    }
  };
  const result = await service.sendText('group secret');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /E2E group protocol pending/);
  assert.equal(state.inserted.length, 0);
});

test('private E2E-required group blocks sticker and image before storage or insert', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'private-group-1', type: 'group', is_private: true };
  service.e2eScopeRepository = { async getScope() { return Ok({ enabled: true, readiness: { ready: false } }); } };
  assert.equal((await service.sendSticker('⚜')).ok, false);
  assert.equal((await service.sendImage({ type: 'image/png', size: 100, name: 'secret.png' })).ok, false);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.uploads.length, 0);
});

test('plaintext outbox refuses E2E-required direct and private group scopes', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Ok({ enabled: true }); } };
  let result = await service.canQueuePlaintextOutbox(state.conversation, state.user);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /не сохранён в офлайн-очереди/i);
  state.conversation = { id: 'private-group-1', type: 'group', is_private: true };
  result = await service.canQueuePlaintextOutbox(state.conversation, state.user);
  assert.equal(result.ok, false);
});

test('plaintext outbox fails closed when E2E scope lookup or group privacy is unavailable', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Err(new Error('scope network timeout')); } };
  let result = await service.canQueuePlaintextOutbox(state.conversation, state.user);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /scope network timeout/);
  state.conversation = { id: 'group-1', type: 'group' };
  result = await service.canQueuePlaintextOutbox(state.conversation, state.user);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /подтвердить приватность/i);
});

test('plaintext outbox remains available for verified legacy direct scope', async () => {
  const { service, state } = fixture();
  state.conversation = { id: 'direct-1', type: 'direct' };
  service.e2eScopeRepository = { async getScope() { return Ok({ enabled: false }); } };
  const result = await service.canQueuePlaintextOutbox(state.conversation, state.user);
  assert.equal(result.ok, true);
});

test('legacy public-group outbox retry retains verified public privacy state', async () => {
  const { service, state } = fixture();
  service.e2eScopeRepository = { async getScope(scope) {
    assert.deepEqual(scope, { type: 'group', id: 'public-group', is_private: false });
    return Ok({ enabled: false });
  } };
  const result = await service.sendText('queued public group message', {
    fromOutbox: true, conversationId: 'public-group', conversationType: 'group', conversationIsPrivate: false,
    expectedUserId: 'user-1'
  });
  assert.equal(result.ok, true);
  assert.equal(state.inserted.length, 1);
});

test('image send removes uploaded object and skips message insert if account changes during upload', async () => {
  let releaseUpload;
  const { service, state } = fixture({ upload: async () => new Promise(resolve => { releaseUpload = () => resolve({ error: null }); }) });
  const pending = service.sendImage({ type: 'image/png', size: 100, name: 'x.png' });
  while (!releaseUpload) await new Promise(resolve => setImmediate(resolve));
  state.user = { id: 'user-2' };
  releaseUpload();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.match(result.error.message, /изменились во время загрузки/i);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.removals.length, 1);
  assert.equal(state.removals[0][0], state.uploads[0].path);
});

test('required private group sends encrypted fan-out and never inserts plaintext', async () => {
  const state = { inserted: [], sent: [] };
  const repository = {
    insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plain-1', ...payload }); }
  };
  const service = new MessageCommandService({
    repository, getUser: () => ({ id: 'user-a' }),
    getConversation: () => ({ id: 'group-e2e', type: 'group', is_private: true }),
    getReplyTarget: () => null, getTopicId: () => null, getMessages: () => [],
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, readiness: { ready: true, missingUserIds: [] }, memberUserIds: ['user-a', 'user-b', 'user-c'] }) },
    e2eRuntime: {
      sendGroup: async (members, body, options) => {
        state.sent.push({ members, body, options });
        return { messageId: 'e2e-group-1', localMessage: { messageId: 'e2e-group-1', body, timestamp: Date.now() }, localPersisted: true, acceptedRecipientCount: 2, failedRecipientCount: 0 };
      },
      getLocalConversation: async () => [{ messageId: 'e2e-group-1', body: 'encrypted group text', timestamp: Date.now() }]
    },
    canSend: async () => true, notify: () => {}, reload: async () => {}, clearReply: () => {}
  });
  const result = await service.sendText('encrypted group text');
  assert.equal(result.ok, true);
  assert.equal(state.sent.length, 1);
  assert.deepEqual(state.sent[0].members, ['user-a', 'user-b', 'user-c']);
  assert.equal(state.sent[0].options.conversationId, 'group-e2e');
  assert.equal(state.inserted.length, 0);
});

test('partial E2E group delivery is surfaced and never falls back to plaintext', async () => {
  const state = { inserted: [], notices: [], applied: [] };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plaintext', ...payload }); } },
    getUser: () => ({ id: 'user-a' }),
    getConversation: () => ({ id: 'group-partial', type: 'group', is_private: true }),
    getReplyTarget: () => null, getTopicId: () => null, getMessages: () => [],
    e2eScopeRepository: {
      getScope: async () => Ok({
        enabled: true,
        readiness: { ready: true, missingUserIds: [] },
        memberUserIds: ['user-a', 'user-b', 'user-c']
      })
    },
    e2eRuntime: {
      sendGroup: async () => ({
        messageId: 'e2e-partial-1',
        acceptedRecipientCount: 1,
        failedRecipientCount: 1,
        failedRecipients: [{ recipient: 'user-c', error: 'device_unavailable' }],
        localMessage: { messageId: 'e2e-partial-1', body: 'group secret', timestamp: Date.now() },
        localPersisted: true
      }),
      getLocalConversation: async () => [{
        messageId: 'e2e-partial-1', body: 'group secret', timestamp: Date.now()
      }]
    },
    notify: message => state.notices.push(message),
    applyLocal: async message => state.applied.push(message)
  });

  const result = await service.sendText('group secret');
  assert.equal(result.ok, true);
  assert.equal(result.value._rimE2E, true);
  assert.equal(result.value._rimE2EPartialDelivery, true);
  assert.equal(result.value._rimE2EAcceptedRecipientCount, 1);
  assert.equal(result.value._rimE2EFailedRecipientCount, 1);
  assert.equal(state.notices.length, 1);
  assert.match(state.notices[0], /доставлено не всем участникам/);
  assert.match(state.notices[0], /Не отправляй его повторно/);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.applied.length, 1);
});

test('E2E-required direct chat uses Signal prekey transport when peer device is registered but peer is offline', async () => {
  const state = { inserted: [], starts: 0, sends: 0, lookups: 0, applied: [] };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plaintext' }); } },
    getUser: () => ({ id: 'user-a' }),
    getConversation: () => ({ id: 'direct-offline', type: 'direct', is_secret: true }),
    getReplyTarget: () => null,
    getMessages: () => [],
    e2eScopeRepository: {
      getScope: async () => {
        state.lookups += 1;
        return Ok({
          enabled: true, peerUserId: 'user-b', memberUserIds: ['user-a', 'user-b'],
          readiness: { ready: state.starts > 0, transportReady: state.starts > 0, identityVerified: false, missingUserIds: [], reason: state.starts > 0 ? null : 'Signal Relay is not connected yet' }
        });
      }
    },
    e2eRuntime: {
      startIncoming: async () => { state.starts += 1; },
      isTransportReady: () => state.starts > 0,
      verifyScopeExchange: async () => { throw new Error('live peer ACK must not be required'); },
      sendDirect: async (peer, body, options) => {
        state.sends += 1;
        assert.equal(peer, 'user-b');
        assert.equal(body, 'offline secret');
        assert.equal(options.conversationId, 'direct-offline');
        return { messageId: 'signal-prekey-1', localMessage: { messageId: 'signal-prekey-1', body, timestamp: Date.now() }, localPersisted: true };
      },
      getLocalConversation: async () => [{ messageId: 'signal-prekey-1', body: 'offline secret', timestamp: Date.now() }]
    },
    applyLocal: async message => state.applied.push(message),
    notify: () => {}
  });
  const result = await service.sendText('offline secret');
  assert.equal(result.ok, true);
  assert.equal(result.value._rimE2E, true);
  assert.equal(state.starts, 1);
  assert.equal(state.lookups, 2);
  assert.equal(state.sends, 1);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.applied.length, 1);
});

test('E2E-required direct chat refuses prekey send until every participant has an active device', async () => {
  const state = { starts: 0, sends: 0, inserted: [] };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plaintext' }); } },
    getUser: () => ({ id: 'user-a' }),
    getConversation: () => ({ id: 'direct-offline', type: 'direct', is_secret: true }),
    getReplyTarget: () => null, getMessages: () => [],
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, readiness: { ready: false, transportReady: false, missingUserIds: ['user-b'], reason: 'device missing' } }) },
    e2eRuntime: { startIncoming: async () => { state.starts += 1; }, isTransportReady: () => true, sendDirect: async () => { state.sends += 1; } }
  });
  const result = await service.sendText('must remain encrypted');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /device missing/);
  assert.equal(state.starts, 0);
  assert.equal(state.sends, 0);
  assert.equal(state.inserted.length, 0);
});

test('E2E offline queue policy uses a cached confirmed scope epoch', async () => {
  const store = { putPendingOutgoing: async () => ({}), getConversation: async () => [] };
  const { service, state } = fixture({
    e2eRuntime: { messageStore: store },
    e2eScopeRepository: { getScope: async () => Ok({ enabled: true, scope: { e2e_epoch: 17 } }) }
  });
  state.conversation.is_private = true;
  const result = await service.canQueueE2EOutbox(state.conversation, state.user);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { scopeType: 'group', scopeEpoch: 17 });
});

test('E2E offline queue policy recovers its epoch from encrypted local history after restart', async () => {
  const store = {
    putPendingOutgoing: async () => ({}),
    getConversation: async () => [{ scopeType: 'direct', scopeEpoch: 23, body: 'decrypted local history' }]
  };
  const { service } = fixture({
    e2eRuntime: { messageStore: store },
    e2eScopeRepository: { getScope: async () => { throw new Error('offline'); } }
  });
  const result = await service.canQueueE2EOutbox({ id: 'direct-offline', type: 'direct', is_secret: true }, { id: 'user-1' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { scopeType: 'direct', scopeEpoch: 23 });
});

test('E2E outbox retries never fall back to plaintext when the scope is disabled', async () => {
  const state = { inserted: [], sends: 0 };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plaintext' }); } },
    getUser: () => ({ id: 'user-1' }),
    getConversation: () => ({ id: 'current', type: 'direct', is_secret: true }),
    getReplyTarget: () => null, getMessages: () => [],
    canSend: async () => true,
    e2eScopeRepository: { getScope: async () => Ok({ enabled: false, readiness: { ready: false } }) },
    e2eRuntime: { sendDirect: async () => { state.sends++; return { messageId: 'sent' }; } }
  });
  const result = await service.sendText('secret queued', {
    fromOutbox: true, outboxId: 'queue-id', conversationId: 'direct-old',
    conversationType: 'direct', expectedUserId: 'user-1', expectedE2E: true
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /отправка открытым текстом запрещена/i);
  assert.equal(state.inserted.length, 0);
  assert.equal(state.sends, 0);
});

test('E2E outbox retries reject a stale scope epoch before invoking Signal', async () => {
  const state = { sends: 0, inserted: [] };
  const service = new MessageCommandService({
    repository: { insert: async payload => { state.inserted.push(payload); return Ok({ id: 'plaintext' }); } },
    getUser: () => ({ id: 'user-1' }),
    getConversation: () => ({ id: 'current', type: 'direct', is_secret: true }),
    getReplyTarget: () => null, getMessages: () => [],
    canSend: async () => true,
    e2eScopeRepository: { getScope: async () => Ok({
      enabled: true, scope: { e2e_epoch: 24 }, peerUserId: 'user-2',
      readiness: { ready: true, transportReady: true, missingUserIds: [] }
    }) },
    e2eRuntime: { isTransportReady: () => true, sendDirect: async () => { state.sends++; return { messageId: 'sent' }; } }
  });
  const result = await service.sendText('stale queued secret', {
    fromOutbox: true, outboxId: 'queue-id', conversationId: 'direct-old',
    conversationType: 'direct', expectedUserId: 'user-1', expectedE2E: true,
    expectedScopeEpoch: 23
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /версия E2E-переписки изменилась/i);
  assert.equal(state.sends, 0);
  assert.equal(state.inserted.length, 0);
});


test('E2E offline queue policy recovers scope epoch from encrypted scope metadata without prior messages', async () => {
  const store = {
    putPendingOutgoing: async () => ({}),
    getScopeMetadata: async () => ({ conversationId: 'direct-new', scopeType: 'direct', scopeEpoch: 37 }),
    getConversation: async () => []
  };
  const { service } = fixture({
    e2eRuntime: { messageStore: store },
    e2eScopeRepository: { getScope: async () => { throw new Error('offline'); } }
  });
  const result = await service.canQueueE2EOutbox({ id: 'direct-new', type: 'direct' }, { id: 'user-1' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { scopeType: 'direct', scopeEpoch: 37 });
});


test('send permission and E2E scope preflight execute concurrently', async () => {
  const started = [];
  let releasePermission;
  let releaseScope;
  const { service, state } = fixture({
    canSend: () => {
      started.push('permission');
      return new Promise(resolve => { releasePermission = resolve; });
    },
    e2eScopeRepository: {
      getScope: () => {
        started.push('scope');
        return new Promise(resolve => { releaseScope = () => resolve(Ok({ enabled: false })); });
      }
    }
  });
  const sending = service.sendText('parallel preflight');
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(started.sort(), ['permission', 'scope']);
  releasePermission(true);
  releaseScope();
  const result = await sending;
  assert.equal(result.ok, true);
  assert.equal(state.inserted.length, 1);
});


test('successful send reconciles the optimistic timeline row by its local ID', async () => {
  let applied = null;
  const { service } = fixture({ applyLocal: async message => { applied = message; } });
  const result = await service.sendText('optimistic message', { optimisticId: 'pending-123' });
  assert.equal(result.ok, true);
  assert.equal(applied?._rimOptimisticId, 'pending-123');
  assert.equal(applied?.body, 'optimistic message');
});

test('reaction refresh updates badges without reloading or leaving the conversation', async () => {
  const { service, state } = fixture({ refreshReactions: async () => {} });
  const result = await service.react('m1', '🎄');
  assert.equal(result.ok, true);
  assert.deepEqual(state.reacted[0], { messageId: 'm1', userId: 'user-1', emoji: '🎄' });
  assert.equal(state.reactionRefreshes, 1);
  assert.equal(state.reloads, 0);
});

test('reaction failures are returned to the picker without a conversation reload', async () => {
  const { service, state } = fixture({ react: async () => Err(new Error('network unavailable')) });
  const result = await service.react('m1', '🎁');
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'network unavailable');
  assert.equal(state.reloads, 0);
});


test('targeted text send validates target and enforces the per-chat send policy', async () => {
  const { service } = fixture();
  let sent = null;
  service.sendText = async (body, options) => { sent = { body, options }; return Ok({ id: 'sent-1' }); };
  const target = { id: 'target-chat', type: 'group', is_private: false };
  const result = await service.sendTextToConversation('Forwarded channel post', target, {
    expectedUserId: 'user-1',
    clientMessageId: 'stable-id',
    replyToMessageId: 'reply-1',
    topicId: 'topic-1',
    optimisticId: 'pending-1'
  });
  assert.equal(result.ok, true);
  assert.equal(sent.body, 'Forwarded channel post');
  assert.equal(sent.options.fromOutbox, true);
  assert.equal(sent.options.conversationId, 'target-chat');
  assert.equal(sent.options.conversationType, 'group');
  assert.equal(sent.options.conversationIsPrivate, false);
  assert.equal(sent.options.outboxId, 'stable-id');
  assert.equal(sent.options.clientMessageId, 'stable-id');
  assert.equal(sent.options.replyToMessageId, 'reply-1');
  assert.equal(sent.options.topicId, 'topic-1');
  assert.equal(sent.options.optimisticId, 'pending-1');
  assert.equal(service.sendTimestampsByConversation.get('target-chat')?.length, 1);
  assert.equal((await service.sendTextToConversation('x', { id: 'bad', type: 'channel' })).ok, false);
  assert.equal((await service.sendTextToConversation('x', { id: 'private-group', type: 'group' })).ok, false);
});


test('edit and delete refresh the message timeline instead of only refreshing reactions', async () => {
  const { service, state } = fixture({ refreshReactions: async () => {} });
  assert.equal((await service.edit('m1', 'edited')).ok, true);
  assert.equal((await service.remove('m1')).ok, true);
  assert.equal(state.reloads, 2);
  assert.equal(state.reactionRefreshes, 0);
});

test('completed edit, delete and reaction mutations do not refresh a newly selected conversation', async () => {
  const { service, state } = fixture({
    update: async () => {
      state.conversation = { id: 'conversation-2', type: 'group' };
      return Ok({ id: 'm1' });
    },
    remove: async () => {
      state.conversation = { id: 'conversation-2', type: 'group' };
      return Ok({ id: 'm1' });
    },
    react: async () => {
      state.conversation = { id: 'conversation-2', type: 'group' };
      return Ok({ active: true });
    },
    refreshReactions: async () => {}
  });
  assert.equal((await service.edit('m1', 'edited')).ok, true);
  assert.equal(state.reloads, 0);
  assert.equal(state.reactionRefreshes, 0);

  state.conversation = { id: 'conversation-1', type: 'group', is_private: false };
  assert.equal((await service.remove('m1')).ok, true);
  assert.equal(state.reloads, 0);
  assert.equal(state.reactionRefreshes, 0);

  state.conversation = { id: 'conversation-1', type: 'group', is_private: false };
  assert.equal((await service.react('m1', '⚜')).ok, true);
  assert.equal(state.reloads, 0);
  assert.equal(state.reactionRefreshes, 0);
});


test('sticker send is cancelled when the authenticated account changes during E2E preflight', async () => {
  let state;
  const { service, state: fixtureState } = fixture({
    e2eScopeRepository: {
      async getScope() {
        state.user = { id: 'user-2' };
        return Ok({ enabled: false });
      }
    }
  });
  state = fixtureState;
  const result = await service.sendSticker('⚜');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Аккаунт изменился во время подготовки отправки/);
  assert.equal(state.inserted.length, 0);
});


test('message deletion reports deferred storage cleanup without undoing the tombstone', async () => {
  const { service, state } = fixture({
    remove: async id => Ok({ id, deleted_at: '2026-12-30T10:00:00Z', storageCleanupPending: true })
  });
  const result = await service.remove('m1');
  assert.equal(result.ok, true);
  assert.deepEqual(state.notices, ['Сообщение удалено, но часть файлов не удалось удалить.']);
  assert.equal(state.reloads, 1);
});

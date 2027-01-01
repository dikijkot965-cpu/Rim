import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { decryptE2EMedia } from '../src/security/e2e/media-crypto.js';
globalThis.crypto ||= webcrypto;
import { VoiceMessageController } from '../src/application/voice-message-controller.js';

test('ensureButton creates recording control once', () => {
  const nodes = {};
  const composer = {
    children: [],
    insertBefore(node, ref) { this._btn = node; this._ref = ref; },
    appendChild(node) { this._btn = node; this.children.push(node); node.parentNode = this; }
  };
  const input = {
    closest() { return composer; },
    parentElement: null,
    parentNode: composer
  };
  composer.children.push(input);
  const documentRef = {
    getElementById(id) {
      if (id === 'messageInput') return input;
      if (id === 'rimReleaseVoiceBtn') return nodes.btn || null;
      return null;
    },
    createElement(tag) {
      const el = {
        type: '', id: '', className: '', title: '', textContent: '',
        listeners: [],
        setAttribute() {},
        addEventListener(type, fn) { this.listeners.push([type, fn]); },
        classList: { add() {}, remove() {} }
      };
      return el;
    }
  };
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    documentRef
  });
  const first = controller.ensureButton();
  nodes.btn = first;
  const second = controller.ensureButton();
  assert.equal(first.id, 'rimReleaseVoiceBtn');
  assert.equal(second, first);
  controller.dispose();
});

test('send uploads blob and inserts message + attachment rows', async () => {
  const calls = [];
  const client = {
    storage: {
      from(bucket) {
        return {
          upload: async (path, blob, opts) => { calls.push(['upload', bucket, path, opts.contentType]); return { error: null }; },
          remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
        };
      }
    },
    from(table) {
      return {
        insert(payload) {
          calls.push(['insert', table, payload]);
          return {
            select() {
              return {
                single: async () => ({ data: { id: 'm1', created_at: '2026-01-01' }, error: null })
              };
            },
            then(resolve) { return Promise.resolve({ error: null }).then(resolve); }
          };
        },
        delete() { return { eq: async () => ({ error: null }) }; }
      };
    }
  };
  // fix insert chain for attachments without select
  client.from = function(table) {
    const api = {
      insert(payload) {
        calls.push(['insert', table, payload]);
        if (table === 'chat_messages') {
          return {
            select() {
              return { single: async () => ({ data: { id: 'm1', created_at: '2026-01-01' }, error: null }) };
            }
          };
        }
        return Promise.resolve({ error: null });
      },
      delete() { return { eq: async () => ({ error: null }) }; }
    };
    return api;
  };

  const reloads = [];
  const controller = new VoiceMessageController({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    notify: () => {},
    reloadMessages: async () => reloads.push('reload'),
    documentRef: { getElementById() { return null; } }
  });
  const blob = new Blob(['abc'], { type: 'audio/webm' });
  const result = await controller.send(blob, 3);
  assert.equal(result.ok, true);
  assert.ok(calls.some(call => call[0] === 'upload' && call[1] === 'chat-files'));
  assert.ok(calls.some(call => call[0] === 'insert' && call[1] === 'chat_messages'));
  assert.ok(calls.some(call => call[0] === 'insert' && call[1] === 'chat_message_attachments'));
  assert.ok(calls.some(call => call[0] === 'insert' && call[1] === 'chat_voice_messages'));
  assert.deepEqual(reloads, ['reload']);
  controller.dispose();
});

test('voice send blocks unknown conversation types before upload', async () => {
  let uploads = 0;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } },
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'unknown-conversation' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /тип переписки/i);
  assert.equal(uploads, 0);
  controller.dispose();
});

test('E2E voice fails closed before Storage upload until the server policy is enabled', async () => {
  let uploads = 0;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } },
    e2eRuntime: { isTransportReady: () => true, async sendDirect() { throw new Error('must not send'); } },
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: {
      enabled: true, peerUserId: 'u2', readiness: { ready: true, transportReady: true, missingUserIds: [] }
    } }) },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Storage RLS-защиты/i);
  assert.equal(uploads, 0);
  assert.equal(controller.sending, false);
  controller.dispose();
});

test('E2E voice sends only encrypted storage bytes and Signal-protected media metadata', async () => {
  const calls = [];
  let sentOptions = null;
  const client = {
    storage: {
      from(bucket) {
        return {
          upload: async (path, blob, options) => {
            calls.push(['upload', bucket, path, blob, options]);
            return { error: null };
          },
          remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
        };
      }
    },
    from(table) {
      return { insert: payload => { calls.push(['insert', table, payload]); return Promise.resolve({ error: null }); } };
    }
  };
  const e2eRuntime = {
    isTransportReady: () => true,
    async sendDirect(peerUserId, body, options) {
      assert.equal(peerUserId, 'u2');
      assert.equal(body, '');
      sentOptions = options;
      return { messageId: `u1:${options.clientMessageId}`, localPersisted: true, failedRecipientCount: 0 };
    }
  };
  const controller = new VoiceMessageController({
    client,
    e2eRuntime,
    e2eEncryptedMediaStorageEnabled: true,
    e2eScopeRepository: {
      getScope: async () => ({
        ok: true,
        value: {
          enabled: true,
          peerUserId: 'u2',
          readiness: { ready: true, transportReady: true, missingUserIds: [] }
        }
      })
    },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    notify: () => {},
    reloadMessages: async () => calls.push(['reload']),
    documentRef: { getElementById() { return null; } }
  });
  const original = new Uint8Array([9, 8, 7, 6, 5, 4]);
  const result = await controller.send(new Blob([original], { type: 'audio/webm;codecs=opus' }), 3);
  assert.equal(result.ok, true);
  const upload = calls.find(call => call[0] === 'upload');
  assert.ok(upload);
  assert.equal(upload[1], 'chat-files');
  assert.match(upload[2], /^u1\/c1\/e2e\/[A-Za-z0-9_-]+\.bin$/);
  assert.equal(upload[4].contentType, 'application/octet-stream');
  assert.equal(upload[4].upsert, false);
  assert.equal(upload[3].type, 'application/octet-stream');
  assert.equal(sentOptions.media.mimeType, 'audio/webm');
  assert.equal(sentOptions.media.senderId, 'u1');
  assert.equal(sentOptions.media.durationSeconds, 3);
  const ciphertext = new Uint8Array(await upload[3].arrayBuffer());
  assert.notDeepEqual(ciphertext, original);
  const decrypted = await decryptE2EMedia(ciphertext, sentOptions.media, {
    userId: 'u1', conversationId: 'c1',
    messageId: sentOptions.clientMessageId, cryptoRef: webcrypto
  });
  assert.deepEqual(decrypted.bytes, original);
  assert.equal(calls.some(call => call[0] === 'insert' && ['chat_messages', 'chat_message_attachments', 'chat_voice_messages'].includes(call[1])), false);
  assert.ok(calls.some(call => call[0] === 'reload'));
  controller.dispose();
});

test('voice send fails closed when direct-chat E2E policy cannot be checked', async () => {
  let uploads = 0;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'direct-unknown', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /не удалось проверить E2E/i);
  assert.equal(uploads, 0);
  assert.equal(controller.sending, false);
  controller.dispose();
});

test('voice send rejects an incomplete E2E scope response before upload', async () => {
  let uploads = 0;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } },
    e2eScopeRepository: { getScope: async () => ({ ok: true }) },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'direct-incomplete', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /состояние E2E.*не подтверждено/i);
  assert.equal(uploads, 0);
  controller.dispose();
});

test('voice E2E preflight holds the send lock while scope verification is pending', async () => {
  let release;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => ({ error: null }) }) } },
    e2eScopeRepository: { getScope: () => new Promise(resolve => { release = () => resolve({ ok: true, value: { enabled: false } }); }) },
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'direct-1', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const first = controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  await Promise.resolve();
  const second = await controller.send(new Blob(['voice-2'], { type: 'audio/webm' }), 2);
  assert.equal(second.ok, false);
  release();
  await first;
  controller.dispose();
});

test('voice send aborts if account changes during E2E scope preflight', async () => {
  let activeUser = 'u1';
  let release;
  let uploads = 0;
  const controller = new VoiceMessageController({
    client: { storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } },
    e2eScopeRepository: { getScope: () => new Promise(resolve => { release = () => resolve({ ok: true, value: { enabled: false } }); }) },
    getUser: () => ({ id: activeUser }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const pending = controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  await Promise.resolve();
  activeUser = 'u2';
  release();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.match(result.error.message, /аккаунт.*изменились/i);
  assert.equal(uploads, 0);
  assert.equal(controller.sending, false);
  controller.dispose();
});

test('voice send removes uploaded blob and skips message insert if account changes during upload', async () => {
  let activeUser = 'u1';
  let releaseUpload;
  const calls = [];
  const client = {
    storage: { from: () => ({
      upload: async path => { calls.push(['upload', path]); await new Promise(resolve => { releaseUpload = resolve; }); return { error: null }; },
      remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
    }) },
    from: table => ({ insert: payload => { calls.push(['insert', table, payload]); throw new Error('insert must not run'); } })
  };
  const controller = new VoiceMessageController({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: activeUser }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const pending = controller.send(new Blob(['voice'], { type: 'audio/webm' }), 2);
  await Promise.resolve();
  await Promise.resolve();
  activeUser = 'u2';
  releaseUpload();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.ok(calls.some(call => call[0] === 'remove'));
  assert.equal(calls.some(call => call[0] === 'insert'), false);
  assert.equal(controller.sending, false);
  controller.dispose();
});

test('stopping a voice recording opens a preview and never sends until explicit confirmation', async () => {
  let recorder;
  const stream = { getTracks: () => [{ stop() {} }] };
  const composer = { inserted: null, insertAdjacentElement(position, node) { this.inserted = node; } };
  const input = { closest: () => composer };
  const doc = {
    getElementById(id) { return id === 'messageInput' ? input : null; },
    createElement(tag) {
      return {
        tagName: tag, children: [], dataset: {}, isConnected: true,
        setAttribute() {}, append(...nodes) { this.children.push(...nodes); },
        addEventListener(type, fn) { this['on' + type] = fn; },
        remove() { this.isConnected = false; }
      };
    }
  };
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    mediaDevices: { getUserMedia: async () => stream },
    MediaRecorderImpl: class {
      constructor(_stream, options) { this.mimeType = options?.mimeType || 'audio/webm'; this.state = 'inactive'; recorder = this; }
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) });
        this.onstop?.();
      }
    },
    documentRef: doc,
    notify: () => {}
  });
  let sends = 0;
  controller.send = async () => { sends += 1; return { ok: true, value: { id: 'm1' } }; };
  await controller.toggleRecording();
  assert.equal(recorder.state, 'recording');
  await controller.toggleRecording();
  assert.equal(controller.preview.blob.size > 0, true);
  assert.equal(sends, 0, 'stop must not automatically send');
  assert.ok(composer.inserted, 'preview panel is inserted beside composer');
  const result = await controller.sendPreview();
  assert.equal(result.ok, true);
  assert.equal(sends, 1, 'explicit confirmation sends exactly once');
  assert.equal(controller.preview, null);
  controller.dispose();
});

test('voice preview cannot be sent to a different conversation after navigation', async () => {
  let activeConversation = 'c1';
  let recorder;
  const composer = { insertAdjacentElement() {} };
  const doc = {
    getElementById(id) { return id === 'messageInput' ? { closest: () => composer } : null; },
    createElement() { return { setAttribute() {}, append() {}, addEventListener() {}, remove() {} }; }
  };
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: activeConversation, type: 'direct' }),
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
    MediaRecorderImpl: class {
      constructor() { recorder = this; this.mimeType = 'audio/webm'; this.state = 'inactive'; }
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['voice']) }); this.onstop?.(); }
    },
    documentRef: doc,
    notify: () => {}
  });
  let sends = 0;
  controller.send = async () => { sends += 1; return { ok: true }; };
  await controller.toggleRecording();
  recorder.stop();
  activeConversation = 'c2';
  const result = await controller.sendPreview();
  assert.equal(result.ok, false);
  assert.equal(sends, 0);
  assert.ok(controller.preview, 'recording remains available to cancel, not misroute');
  controller.dispose();
});

test('voice upload validates the captured conversation again at the send boundary', async () => {
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c2', type: 'direct' }),
    notify: () => {}
  });
  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 1, {
    userId: 'u1', conversationId: 'c1'
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /другой переписке/);
  assert.equal(controller.sending, false);
  controller.dispose();
});


test('cancelling while microphone permission is pending never starts a recorder later', async () => {
  let resolvePermission;
  let recorderConstructions = 0;
  let stoppedTracks = 0;
  const stream = { getTracks: () => [{ stop() { stoppedTracks += 1; } }] };
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    mediaDevices: { getUserMedia: () => new Promise(resolve => { resolvePermission = resolve; }) },
    MediaRecorderImpl: class {
      constructor() { recorderConstructions += 1; this.state = 'inactive'; }
      static isTypeSupported() { return true; }
    },
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  const starting = controller.toggleRecording();
  await Promise.resolve();
  assert.equal(controller.starting, true);
  assert.equal(controller.cancelRecording(), true);
  resolvePermission(stream);
  await starting;
  assert.equal(recorderConstructions, 0);
  assert.equal(stoppedTracks, 1);
  assert.equal(controller.starting, false);
  assert.equal(controller.recorder, null);
  assert.equal(controller.preview, null);
  controller.dispose();
});


test('cancelling an active recording discards it instead of creating a preview', async () => {
  let recorder;
  let stoppedTracks = 0;
  const stream = { getTracks: () => [{ stop() { stoppedTracks += 1; } }] };
  const controller = new VoiceMessageController({
    client: {},
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    mediaDevices: { getUserMedia: async () => stream },
    MediaRecorderImpl: class {
      constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; recorder = this; }
      static isTypeSupported() { return true; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['voice']) });
        this.onstop?.();
      }
    },
    notify: () => {},
    documentRef: { getElementById() { return null; } }
  });
  await controller.toggleRecording();
  assert.equal(recorder.state, 'recording');
  assert.equal(controller.cancelRecording(), true);
  assert.equal(controller.preview, null);
  assert.equal(controller.recordContext, null);
  assert.equal(controller.recorder, null);
  assert.equal(stoppedTracks, 1);
  controller.dispose();
});


test('composer exposes a cancel control while microphone permission is pending', async () => {
  let resolvePermission;
  let cancelHandler;
  let cancelRemoved = false;
  let stoppedTracks = 0;
  const composer = { appendChild(node) { node.parentNode = this; }, };
  const input = { closest: () => composer };
  let cancelNode = null;
  const documentRef = {
    getElementById(id) { return id === 'messageInput' ? input : id === 'rimVoiceCancelBtn' && !cancelRemoved ? cancelNode : null; },
    createElement() {
      cancelNode = {
        setAttribute() {},
        addEventListener(_type, handler) { cancelHandler = handler; },
        remove() { cancelRemoved = true; }
      };
      return cancelNode;
    }
  };
  const stream = { getTracks: () => [{ stop() { stoppedTracks += 1; } }] };
  const controller = new VoiceMessageController({
    client: {}, getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1', type: 'direct' }),
    mediaDevices: { getUserMedia: () => new Promise(resolve => { resolvePermission = resolve; }) },
    MediaRecorderImpl: class { constructor() { throw new Error('must not construct after cancel'); } },
    notify: () => {}, documentRef
  });
  const starting = controller.toggleRecording();
  await Promise.resolve();
  assert.ok(cancelNode);
  assert.equal(cancelRemoved, false);
  cancelHandler();
  assert.equal(cancelRemoved, true);
  resolvePermission(stream);
  await starting;
  assert.equal(stoppedTracks, 1);
  assert.equal(controller.recorder, null);
  controller.dispose();
});


test('normal voice send remains successful when the post-commit message refresh fails', async () => {
  let uploads = 0;
  const notifications = [];
  const client = {
    storage: {
      from() {
        return {
          upload: async () => { uploads += 1; return { error: null }; },
          remove: async () => ({ error: null })
        };
      }
    },
    from(table) {
      return {
        insert() {
          if (table === 'chat_messages') {
            return { select() { return { single: async () => ({ data: { id: 'voice-1', created_at: '2026-12-27T10:00:00Z' }, error: null }) }; } };
          }
          if (table === 'chat_voice_messages') return Promise.reject(new Error('voice metadata unavailable'));
          return Promise.resolve({ error: null });
        },
        delete() { return { eq() { return { eq: async () => ({ error: null }) }; } }; }
      };
    }
  };
  const controller = new VoiceMessageController({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1', type: 'direct' }),
    reloadMessages: async () => { throw new Error('history refresh unavailable'); },
    moveChatToTop: () => {},
    notify: message => { notifications.push(message); if (/уже отправлено/.test(message)) throw new Error('toast unavailable'); }
  });

  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 4);

  assert.equal(result.ok, true, 'a committed message must not be reported as a failed send');
  assert.equal(uploads, 1);
  assert.equal(controller.sending, false);
  assert.ok(notifications.some(message => /уже отправлено/.test(message)));
  controller.dispose();
});

test('normal voice send rolls back its uploaded object when message insertion fails', async () => {
  const removed = [];
  const client = {
    storage: {
      from() {
        return {
          upload: async () => ({ error: null }),
          remove: async paths => { removed.push(...paths); return { error: null }; }
        };
      }
    },
    from(table) {
      return {
        insert() {
          if (table === 'chat_messages') {
            return { select() { return { single: async () => ({ data: null, error: new Error('database unavailable') }) }; } };
          }
          return Promise.resolve({ error: null });
        },
        delete() { return { eq() { return { eq: async () => ({ error: null }) }; } }; }
      };
    }
  };
  const controller = new VoiceMessageController({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: 'conversation-1', type: 'direct' }),
    notify: () => {}
  });

  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 4);

  assert.equal(result.ok, false);
  assert.equal(removed.length, 1);
  assert.match(removed[0], /^user-1\/conversation-1\//);
  assert.equal(controller.sending, false);
  controller.dispose();
});

test('E2E voice send releases its send lock when secure message IDs are unavailable', async () => {
  const originalCrypto = globalThis.crypto;
  let uploads = 0;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: {} });
  try {
    const controller = new VoiceMessageController({
      client: {
        storage: {
          from() {
            return {
              upload: async () => { uploads += 1; return { error: null }; },
              remove: async () => ({ error: null })
            };
          }
        }
      },
      e2eEncryptedMediaStorageEnabled: true,
      e2eScopeRepository: {
        getScope: async () => ({
          ok: true,
          value: { enabled: true, readiness: { ready: true, transportReady: true }, peerUserId: 'peer-1' }
        })
      },
      e2eRuntime: { isTransportReady: () => true, sendDirect: async () => ({ messageId: 'must-not-send' }) },
      getUser: () => ({ id: 'user-1' }),
      getActiveConversation: () => ({ id: 'conversation-1', type: 'direct' }),
      notify: () => {}
    });

    const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 4);
    assert.equal(result.ok, false);
    assert.equal(controller.sending, false);
    assert.equal(uploads, 0);
    controller.dispose();
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: originalCrypto });
  }
});

test('plain voice send checks the secure message ID before uploading when WebCrypto is unavailable', async () => {
  const originalCrypto = globalThis.crypto;
  let uploads = 0;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: {} });
  try {
    const controller = new VoiceMessageController({
      client: {
        storage: {
          from() {
            return {
              upload: async () => { uploads += 1; return { error: null }; },
              remove: async () => ({ error: null })
            };
          }
        },
        from() {
          return { insert() { return Promise.resolve({ error: null }); } };
        }
      },
      e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
      getUser: () => ({ id: 'user-1' }),
      getActiveConversation: () => ({ id: 'conversation-1', type: 'direct' }),
      notify: () => {}
    });

    const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 4);
    assert.equal(result.ok, false);
    assert.equal(uploads, 0);
    assert.equal(controller.sending, false);
    controller.dispose();
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, writable: true, value: originalCrypto });
  }
});


test('normal voice send stays successful when navigation happens after message and attachment commit', async () => {
  let activeConversationId = 'conversation-1';
  let uploads = 0;
  let reloads = 0;
  let moves = 0;
  const notifications = [];
  const client = {
    storage: {
      from() {
        return {
          upload: async () => { uploads += 1; return { error: null }; },
          remove: async () => ({ error: null })
        };
      }
    },
    from(table) {
      return {
        insert() {
          if (table === 'chat_messages') {
            return { select() { return { single: async () => ({ data: { id: 'voice-committed', created_at: '2026-12-27T10:00:00Z' }, error: null }) }; } };
          }
          if (table === 'chat_voice_messages') {
            activeConversationId = 'conversation-2';
          }
          return Promise.resolve({ error: null });
        },
        delete() { return { eq() { return { eq: async () => ({ error: null }) }; } }; }
      };
    }
  };
  const controller = new VoiceMessageController({
    client,
    e2eScopeRepository: { getScope: async () => ({ ok: true, value: { enabled: false } }) },
    getUser: () => ({ id: 'user-1' }),
    getActiveConversation: () => ({ id: activeConversationId, type: 'direct' }),
    reloadMessages: async () => { reloads += 1; },
    moveChatToTop: () => { moves += 1; },
    notify: message => notifications.push(message)
  });

  const result = await controller.send(new Blob(['voice'], { type: 'audio/webm' }), 4);

  assert.equal(result.ok, true, 'a committed message must not be reported as failed after navigation');
  assert.equal(uploads, 1);
  assert.equal(reloads, 0);
  assert.equal(moves, 0);
  assert.ok(notifications.some(message => /исходную переписку/.test(message)));
  assert.equal(controller.sending, false);
  controller.dispose();
});


test('voice rollback uses a confirmed tombstone and preserves media when rollback is rejected', () => {
  const source = readFileSync(new URL('../src/application/voice-message-controller.ts', import.meta.url), 'utf8');
  assert.match(source, /\.update\(\{ deleted_at: new Date\(\)\.toISOString\(\) \}\)/);
  assert.match(source, /rollback\.error/);
  assert.match(source, /messageCleanupSucceeded/);
  assert.doesNotMatch(source.slice(source.indexOf("if (uploaded && !attachmentInserted)")), /chat_messages'\)\.delete\(\)/);
});

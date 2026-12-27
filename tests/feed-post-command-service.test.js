import test from 'node:test';
import assert from 'node:assert/strict';
import { FeedPostCommandService } from '../src/application/feed-post-command-service.js';

function setup(overrides = {}) {
  const calls = [];
  const text = { value: 'Новая запись' };
  const modal = { _pendingFiles: [], classList: { add() {} }, setAttribute() {} };
  const button = { disabled: false, isConnected: true, setAttribute() {}, removeAttribute() {} };
  const documentRef = {
    getElementById(id) {
      return ({ rimFeedComposeText: text, rimFeedComposeModal: modal, rimFeedPublishBtn: button })[id] || null;
    },
    querySelectorAll() { return [{ value: 'topic-1' }]; }
  };
  const client = {
    from(table) {
      return {
        insert(payload) {
          calls.push(['insert', table, payload]);
          return { select() { return { maybeSingle: async () => ({ data: { id: 'post-1', created_at: '2026-11-29T12:00:00Z' }, error: null }) }; } };
        },
        delete() { return { eq: async (...args) => { calls.push(['delete', table, ...args]); return { error: null }; } }; }
      };
    },
    storage: { from: () => ({}) }
  };
  const notices = [];
  const storage = new Map();
  const localStorage = {
    getItem(key) { return storage.has(key) ? storage.get(key) : null; },
    setItem(key, value) { storage.set(key, String(value)); },
    removeItem(key) { storage.delete(key); }
  };
  const service = new FeedPostCommandService({
    client: overrides.client || client,
    getUser: overrides.getUser || (() => ({ id: 'u1' })),
    documentRef,
    windowRef: { localStorage, currentProfile: { display_name: 'Тестовый автор' }, renderFeedList: async () => calls.push(['refresh']) },
    notify: message => notices.push(message),
    logger: { info() {}, warn() {}, error() {} },
    maxFiles: overrides.maxFiles,
    maxFileBytes: overrides.maxFileBytes
  });
  return { service, calls, notices, text, modal, button, storage };
}

test('feed publisher persists through feed_posts and refreshes the live feed', async () => {
  const { service, calls, notices, text, modal, storage } = setup();
  const result = await service.publishFromComposer();
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], ['insert', 'feed_posts', {
    author_id: 'u1', body: 'Новая запись', topic_ids: ['topic-1'],
    visibility: 'public', comments_enabled: true, published_at: calls[0][2].published_at
  }]);
  assert.equal(modal._pendingFiles.length, 0);
  assert.equal(text.value, '');
  assert.ok(calls.some(call => call[0] === 'refresh'));
  const cached = JSON.parse(storage.get('rim_feed_posts_v1') || '[]');
  assert.equal(cached[0].id, 'post-1');
  assert.equal(cached[0].authorId, 'u1');
  assert.equal(cached[0].text, 'Новая запись');
  assert.match(notices.join(' '), /сохранена в Ленте/);
});

test('feed publisher refuses guest and empty submissions without database writes', async () => {
  const guest = setup({ getUser: () => null });
  assert.equal((await guest.service.publishFromComposer()).ok, false);
  assert.equal(guest.calls.length, 0);
  const empty = setup();
  empty.text.value = '   ';
  assert.equal((await empty.service.publishFromComposer()).ok, false);
  assert.equal(empty.calls.length, 0);
});

test('feed publisher reports backend errors and releases the submit lock', async () => {
  const client = {
    from: () => ({
      insert: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: new Error('RLS rejected insert') }) }) })
    })
  };
  const { service, notices, button } = setup({ client });
  const result = await service.publishFromComposer();
  assert.equal(result.ok, false);
  assert.match(notices.join(' '), /RLS rejected insert/);
  assert.equal(button.disabled, false);
  assert.equal(service.inFlight, false);
});

test('feed publisher serializes concurrent submissions', async () => {
  let release;
  const client = {
    from: () => ({
      insert: () => ({ select: () => ({ maybeSingle: () => new Promise(resolve => { release = () => resolve({ data: { id: 'p1', created_at: new Date().toISOString() }, error: null }); }) }) })
    })
  };
  const { service } = setup({ client });
  const first = service.publishFromComposer();
  await Promise.resolve();
  const second = await service.publishFromComposer();
  assert.equal(second.ok, false);
  release();
  assert.equal((await first).ok, true);
});


test('failed attachment upload rolls back only media created by this attempt', async () => {
  const calls = [];
  const text = { value: 'Публикация с вложением' };
  const modal = { _pendingFiles: [{ name: 'new.png', type: 'image/png', size: 128 }], classList: { add() {} }, setAttribute() {} };
  const button = { disabled: false, isConnected: true, setAttribute() {}, removeAttribute() {} };
  const documentRef = {
    getElementById(id) {
      return ({ rimFeedComposeText: text, rimFeedComposeModal: modal, rimFeedPublishBtn: button })[id] || null;
    },
    querySelectorAll() { return []; }
  };
  const asResult = result => ({ then: (resolve, reject) => Promise.resolve(result).then(resolve, reject) });
  const mediaDelete = {
    eq(column, value) { calls.push(['media-delete-eq', column, value]); return this; },
    in(column, values) { calls.push(['media-delete-in', column, [...values]]); return asResult({ error: null }); }
  };
  const client = {
    from(table) {
      if (table === 'feed_posts') {
        return {
          insert(payload) {
            calls.push(['post-insert', payload]);
            return { select: () => ({ maybeSingle: async () => ({ data: { id: 'post-new', created_at: '2026-11-30T00:00:00Z' }, error: null }) }) };
          },
          delete() {
            const query = { eq(column, value) { calls.push(['post-delete-eq', column, value]); return this; }, then: resolve => Promise.resolve({ error: null }).then(resolve) };
            return query;
          }
        };
      }
      if (table === 'rim_feed_post_media') {
        return {
          select: () => ({ eq: async () => ({ data: [{ id: 'existing-media-row' }], error: null }) }),
          insert(payload) { calls.push(['media-insert', payload]); return asResult({ error: null }); },
          delete() { calls.push(['media-delete']); return mediaDelete; }
        };
      }
      throw new Error('Unexpected table: ' + table);
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'feed-media');
        return {
          upload: async path => { calls.push(['storage-upload', path]); return { error: null }; },
          createSignedUrl: async () => ({ data: null, error: new Error('signed URL service unavailable') }),
          remove: async paths => { calls.push(['storage-remove', [...paths]]); return { error: null }; }
        };
      }
    }
  };
  const service = new FeedPostCommandService({
    client, getUser: () => ({ id: 'u1' }), documentRef,
    windowRef: {}, notify() {}, logger: { info() {}, warn() {}, error() {} }
  });

  const result = await service.publishFromComposer();
  assert.equal(result.ok, false);
  assert.ok(calls.some(call => call[0] === 'media-delete-in' && call[1] === 'storage_path'));
  const scopedDelete = calls.find(call => call[0] === 'media-delete-in');
  assert.equal(scopedDelete[2].length, 1);
  assert.ok(calls.some(call => call[0] === 'storage-remove' && call[1].length === 1));
  assert.ok(calls.some(call => call[0] === 'post-delete-eq' && call[1] === 'id' && call[2] === 'post-new'));
  assert.equal(service.inFlight, false);
});


test('committed feed publication survives notification, composer, renderer and logger failures', async () => {
  const env = setup();
  env.modal.classList.add = () => { throw new Error('composer DOM unavailable'); };
  env.service.notify = () => { throw new Error('notification adapter unavailable'); };
  env.service.window.renderFeedList = async () => { throw new Error('renderer unavailable'); };
  env.service.logger = {
    warn() { throw new Error('warn logger unavailable'); },
    info() { throw new Error('info logger unavailable'); },
    error() { throw new Error('error logger unavailable'); }
  };

  const result = await env.service.publishFromComposer();
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'post-1');
  assert.equal(env.calls.some(call => call[0] === 'delete'), false);
  assert.equal(env.service.inFlight, false);
  assert.equal(env.button.disabled, false);
});


test('feed publisher enforces configured finite per-file upload limits before storage writes', async () => {
  const env = setup({ maxFileBytes: 1024 });
  env.modal._pendingFiles = [{ name: 'oversized.png', type: 'image/png', size: 1025 }];
  const result = await env.service.publishFromComposer();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /1024 байт/);
  assert.equal(env.calls.some(call => call[0] === 'storage-upload'), false);
  assert.equal(env.service.inFlight, false);
});

test('feed publisher falls back to the safe default for non-finite upload limits', async () => {
  const env = setup({ maxFileBytes: Number.POSITIVE_INFINITY });
  env.modal._pendingFiles = [{ name: 'oversized.png', type: 'image/png', size: 25 * 1024 * 1024 + 1 }];
  const result = await env.service.publishFromComposer();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /26214400 байт/);
  assert.equal(env.calls.some(call => call[0] === 'storage-upload'), false);
});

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
  const service = new FeedPostCommandService({
    client: overrides.client || client,
    getUser: overrides.getUser || (() => ({ id: 'u1' })),
    documentRef,
    windowRef: { renderFeedList: async () => calls.push(['refresh']) },
    notify: message => notices.push(message),
    logger: { info() {}, warn() {}, error() {} }
  });
  return { service, calls, notices, text, modal, button };
}

test('feed publisher persists through feed_posts and refreshes the live feed', async () => {
  const { service, calls, notices, text, modal } = setup();
  const result = await service.publishFromComposer();
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], ['insert', 'feed_posts', {
    author_id: 'u1', body: 'Новая запись', topic_ids: ['topic-1'],
    visibility: 'public', comments_enabled: true, published_at: calls[0][2].published_at
  }]);
  assert.equal(modal._pendingFiles.length, 0);
  assert.equal(text.value, '');
  assert.ok(calls.some(call => call[0] === 'refresh'));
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

import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageTimelineController } from '../src/application/message-timeline-controller.js';

function fixture() {
  let conversation = { id: 'c1' };
  let rows = [];
  let realtimeHandler;
  const queries = [];
  const repository = {
    client: {
      channel() { return { on(_event, _filter, handler) { realtimeHandler = handler; return this; }, subscribe(callback) { queueMicrotask(() => callback('SUBSCRIBED')); return this; } }; },
      async removeChannel() {}
    },
    async getLatest(id) { queries.push(id); return { ok: true, value: [{ id: 'm1', conversation_id: id, body: 'from-db', created_at: '2026-11-13T10:00:00Z' }] }; },
    async getBefore() { return { ok: true, value: [] }; },
    async getAfter() { return { ok: true, value: [] }; },
    async getByIds() { return { ok: true, value: [] }; }
  };
  const controller = new MessageTimelineController({ repository, getConversation: () => conversation, getMessages: () => rows, setMessages: value => { rows = value; }, render: async () => {}, logger: { warn() {} } });
  return { controller, get rows() { return rows; }, set conversation(value) { conversation = value; }, queries, emit(payload) { realtimeHandler?.(payload); } };
}

test('latest load reconciles Realtime INSERT received while the database request is pending', async () => {
  const f = fixture();
  let resolveQuery;
  f.controller.repository.getLatest = () => new Promise(resolve => { resolveQuery = resolve; });
  const loading = f.controller.loadLatest();
  await Promise.resolve();
  await f.controller.applyRealtime({ eventType: 'INSERT', new: { id: 'm2', conversation_id: 'c1', body: 'realtime', created_at: '2026-11-13T10:01:00Z' } });
  resolveQuery({ ok: true, value: [{ id: 'm1', conversation_id: 'c1', body: 'from-db', created_at: '2026-11-13T10:00:00Z' }] });
  await loading;
  assert.deepEqual(f.rows.map(row => row.id), ['m1', 'm2']);
});

test('subscription remains active after a later history reload', async () => {
  const f = fixture();
  await f.controller.loadLatest();
  await f.controller.subscribe();
  await f.controller.loadLatest(); // Must not invalidate the subscription epoch.
  f.emit({ eventType: 'INSERT', new: { id: 'm2', conversation_id: 'c1', body: 'new', created_at: '2026-11-13T10:01:00Z' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.rows.some(row => row.id === 'm2'));
});

test('stale conversation Realtime payloads are ignored', async () => {
  const f = fixture();
  await f.controller.loadLatest();
  await f.controller.applyRealtime({ eventType: 'INSERT', new: { id: 'other', conversation_id: 'c2', body: 'wrong chat', created_at: '2026-11-13T10:01:00Z' } });
  assert.deepEqual(f.rows.map(row => row.id), ['m1']);
});

test('an older-page request for the previous chat does not block pagination in the newly active chat', async () => {
  const f = fixture();
  let releaseFirst;
  let beforeCalls = 0;
  f.controller.repository.getBefore = id => {
    beforeCalls++;
    if (id === 'c1') return new Promise(resolve => { releaseFirst = resolve; });
    return Promise.resolve({ ok: true, value: [{ id: 'c2-old', conversation_id: 'c2', created_at: '2026-11-12T10:00:00Z' }] });
  };
  f.controller.setMessages([{ id: 'c1-new', conversation_id: 'c1', created_at: '2026-11-14T10:00:00Z' }]);
  f.controller.hasOlder = true;
  const first = f.controller.loadOlder();
  await Promise.resolve();
  f.conversation = { id: 'c2' };
  await f.controller.loadLatest();
  f.controller.setMessages([{ id: 'c2-new', conversation_id: 'c2', created_at: '2026-11-14T11:00:00Z' }]);
  f.controller.hasOlder = true;
  const second = await f.controller.loadOlder();
  assert.equal(beforeCalls, 2);
  assert.deepEqual(second.map(row => row.id), ['c2-old']);
  releaseFirst({ ok: true, value: [{ id: 'c1-old', conversation_id: 'c1', created_at: '2026-11-13T10:00:00Z' }] });
  await first;
  assert.equal(f.controller.loadingOlder, false);
});

test('around windows retain independent sparse segments and support forward pagination', async () => {
  const f = fixture();
  f.controller.getUser = () => ({ id: 'u1' });
  f.controller.repository.getAround = async (_id, target) => ({
    ok: true,
    value: {
      rows: [{ id: target.id, conversation_id: 'c1', created_at: target.created_at }],
      hasOlder: true,
      hasNewer: true
    }
  });
  await f.controller.loadAround({ id: 'old-hit', conversation_id: 'c1', created_at: '2026-11-01T10:00:00Z' });
  await f.controller.loadAround({ id: 'new-hit', conversation_id: 'c1', created_at: '2026-11-20T10:00:00Z' });
  assert.equal(f.controller.historyWindows.get('u1:c1').length, 2);
  assert.equal(f.controller.hasOlder, true);
  assert.equal(f.controller.hasNewer, true);
  let afterCalls = 0;
  f.controller.repository.getAfter = async () => {
    afterCalls += 1;
    return { ok: true, value: [{ id: 'next', conversation_id: 'c1', created_at: '2026-11-20T10:01:00Z' }] };
  };
  const newer = await f.controller.loadNewer();
  assert.equal(afterCalls, 1);
  assert.equal(newer[0].id, 'next');
  assert.ok(f.rows.some(row => row.id === 'next'));
});

test('page size is bounded to a safe integer range', () => {
  const f = fixture();
  f.controller.pageSize = 999;
  const bounded = new MessageTimelineController({
    repository: f.controller.repository,
    getConversation: () => ({ id: 'c1' }), getMessages: () => [], setMessages() {}, render() {}, pageSize: 999
  });
  assert.equal(bounded.pageSize, 200);
});

test('stale subscription request cannot attach after a newer conversation wins', async () => {
  const f = fixture();
  const attached = [];
  let releaseRemoval;
  let removalStarted = false;
  f.controller.repository.client.channel = name => {
    attached.push(name);
    return { on() { return this; }, subscribe() { return this; } };
  };
  f.controller.repository.client.removeChannel = async () => {
    if (!removalStarted) {
      removalStarted = true;
      await new Promise(resolve => { releaseRemoval = resolve; });
    }
  };

  await f.controller.subscribe();
  f.conversation = { id: 'c2' };
  const stale = f.controller.subscribe();
  await Promise.resolve();
  f.conversation = { id: 'c3' };
  const current = f.controller.subscribe();
  await Promise.resolve();
  assert.deepEqual(attached, ['rim-message-timeline-c1']);
  releaseRemoval();
  await Promise.all([stale, current]);

  assert.deepEqual(attached, ['rim-message-timeline-c1', 'rim-message-timeline-c3']);
  assert.equal(f.controller.channelId, 'c3');
});

test('older-page locks are tracked independently per conversation', async () => {
  const f = fixture();
  let releaseFirst;
  let releaseSecond;
  f.controller.repository.getBefore = id => id === 'c1'
    ? new Promise(resolve => { releaseFirst = resolve; })
    : new Promise(resolve => { releaseSecond = resolve; });

  f.controller.setMessages([{ id: 'c1-new', conversation_id: 'c1', created_at: '2026-11-14T10:00:00Z' }]);
  f.controller.hasOlder = true;
  const first = f.controller.loadOlder();
  await Promise.resolve();
  f.conversation = { id: 'c2' };
  await f.controller.loadLatest();
  f.controller.setMessages([{ id: 'c2-new', conversation_id: 'c2', created_at: '2026-11-14T11:00:00Z' }]);
  f.controller.hasOlder = true;
  const second = f.controller.loadOlder();
  assert.equal(f.controller.loadingOlder, true);
  releaseFirst({ ok: true, value: [{ id: 'c1-old', conversation_id: 'c1', created_at: '2026-11-13T10:00:00Z' }] });
  await first;
  assert.equal(f.controller.loadingOlder, true, 'completion for c1 must not clear c2 lock');
  releaseSecond({ ok: true, value: [{ id: 'c2-old', conversation_id: 'c2', created_at: '2026-11-12T10:00:00Z' }] });
  await second;
  assert.equal(f.controller.loadingOlder, false);
});

test('older-page cursor skips local E2E rows and uses the oldest server-backed message', async () => {
  const f = fixture();
  let cursor;
  f.controller.repository.getBefore = async (_id, value) => { cursor = value; return { ok: true, value: [] }; };
  f.controller.setMessages([
    { id: 'e2e-local-oldest', conversation_id: 'c1', created_at: '2026-11-10T10:00:00Z', _rimLocalOnly: true },
    { id: 'server-oldest', conversation_id: 'c1', created_at: '2026-11-11T10:00:00Z' },
    { id: 'server-newest', conversation_id: 'c1', created_at: '2026-11-12T10:00:00Z' }
  ]);
  f.controller.hasOlder = true;
  await f.controller.loadOlder();
  assert.equal(cursor.id, 'server-oldest');
});

test('loadAround replaces the timeline with a bounded search-hit context', async () => {
  const f = fixture();
  f.controller.repository.getAround = async (_id, target) => ({ ok: true, value: {
    rows: [{ id: 'before', conversation_id: 'c1', created_at: '2026-11-13T09:59:00Z' }, target, { id: 'after', conversation_id: 'c1', created_at: '2026-11-13T10:01:00Z' }],
    hasOlder: true
  } });
  const result = await f.controller.loadAround({ id: 'hit', conversation_id: 'c1', created_at: '2026-11-13T10:00:00Z', body: 'found' });
  assert.deepEqual(result.map(row => row.id), ['before', 'hit', 'after']);
  assert.equal(f.controller.hasOlder, true);
  assert.equal(f.rows[1].body, 'found');
});

test('private E2E group merges decrypted local rows into the normal conversation timeline', async () => {
  let messages = [];
  const conversation = { id: 'group-e2e-1', type: 'group', is_private: true, e2e_mode: 'required' };
  const controller = new MessageTimelineController({
    repository: { client: { async removeChannel() {} }, async getLatest() { return { ok: true, value: [] }; } },
    getConversation: () => conversation,
    getMessages: () => messages,
    setMessages: value => { messages = value; },
    loadLocalMessages: async () => [{ messageId: 'local-1', conversationId: conversation.id, senderId: 'user-a', body: 'secret group message', timestamp: Date.parse('2026-11-22T12:00:00Z') }],
    getUser: () => ({ id: 'user-a' }), render: async () => {}, logger: { warn() {} }
  });
  await controller.loadLatest();
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, 'local-1');
  assert.equal(messages[0]._rimEncrypted, true);
  assert.equal(messages[0]._rimLocalOnly, true);
});


test('loadAround opens a local-only E2E search hit without querying Supabase', async () => {
  const conversation = { id: 'secret-c1', type: 'direct', is_secret: true, e2e_mode: 'required' };
  let rows = [];
  let serverQueried = false;
  const controller = new MessageTimelineController({
    repository: { async getAround() { serverQueried = true; return { ok: false, error: new Error('must not query server for local-only hit') }; } },
    getConversation: () => conversation,
    getMessages: () => rows,
    setMessages: value => { rows = value; },
    render: async () => {},
    getUser: () => ({ id: 'alice' }),
    loadLocalMessages: async (_conversation, options) => {
      assert.equal(options.limit, 5000);
      return [
        { messageId: 'alice:one', conversationId: 'secret-c1', senderId: 'alice', body: 'first', timestamp: 100 },
        { messageId: 'bob:hit', conversationId: 'secret-c1', senderId: 'bob', body: 'needle', timestamp: 200 },
        { messageId: 'alice:three', conversationId: 'secret-c1', senderId: 'alice', body: 'third', timestamp: 300 }
      ];
    }
  });
  const result = await controller.loadAround({
    id: 'bob:hit', conversation_id: 'secret-c1', created_at: new Date(200).toISOString(), _rimLocalOnly: true
  });
  assert.equal(serverQueried, false);
  assert.deepEqual(result.map(row => row.id), ['alice:one', 'bob:hit', 'alice:three']);
  assert.equal(rows[1]._rimLocalOnly, true);
});


test('reopening a conversation waits for the previous Realtime channel teardown', async () => {
  const f = fixture();
  const attached = [];
  let releaseRemoval;
  let removalStarted = false;
  f.controller.repository.client.channel = name => {
    attached.push(name);
    return { on() { return this; }, subscribe() { return this; } };
  };
  f.controller.repository.client.removeChannel = async () => {
    if (!removalStarted) {
      removalStarted = true;
      await new Promise(resolve => { releaseRemoval = resolve; });
    }
  };
  await f.controller.subscribe();
  const closing = f.controller.unsubscribe();
  await Promise.resolve();
  const reopening = f.controller.subscribe({ force: true });
  await Promise.resolve();
  assert.deepEqual(attached, ['rim-message-timeline-c1']);
  releaseRemoval();
  await Promise.all([closing, reopening]);
  assert.deepEqual(attached, ['rim-message-timeline-c1', 'rim-message-timeline-c1']);
  assert.equal(f.controller.channelId, 'c1');
});


test('latest history renders without waiting for offline IndexedDB persistence', async () => {
  let renderCompleted = false;
  let releaseCacheRead;
  const conversation = { id: 'c1', type: 'direct', e2e_mode: 'off' };
  const controller = new MessageTimelineController({
    repository: {
      async getLatest() {
        return { ok: true, value: [{ id: 'm1', conversation_id: 'c1', body: 'server history', created_at: '2026-11-13T10:00:00Z' }] };
      }
    },
    getConversation: () => conversation,
    getMessages: () => [],
    setMessages() {},
    render: async () => { renderCompleted = true; },
    offlineCache: {
      read: () => new Promise(resolve => { releaseCacheRead = resolve; }),
      async write() { return true; }
    },
    getUser: () => ({ id: 'u1' }),
    logger: { warn() {} }
  });

  const rows = await controller.loadLatest();
  assert.equal(renderCompleted, true);
  assert.equal(rows[0].id, 'm1');
  assert.equal(typeof releaseCacheRead, 'function');
  releaseCacheRead([]);
});


test('a stalled offline-cache read cannot leave a failed history load spinning forever', async () => {
  const controller = new MessageTimelineController({
    repository: { async getLatest() { return { ok: false, error: new Error('network unavailable') }; } },
    getConversation: () => ({ id: 'c1', type: 'direct' }),
    getMessages: () => [],
    setMessages() {},
    render: async () => {},
    offlineCache: { read: () => new Promise(() => {}) },
    getUser: () => ({ id: 'u1' }),
    logger: { warn() {} }
  });

  await assert.rejects(controller.loadLatest(), /network unavailable/);
});


test('reopening a direct conversation paints the remembered timeline before the server request resolves', async () => {
  const f = fixture();
  f.controller.getUser = () => ({ id: 'u1' });
  await f.controller.loadLatest();
  let release;
  f.controller.repository.getLatest = () => new Promise(resolve => { release = resolve; });
  let rendered = 0;
  f.controller.render = async () => { rendered += 1; };
  const pending = f.controller.loadLatest();
  assert.deepEqual(f.rows.map(row => row.id), ['m1']);
  assert.equal(rendered, 1, 'the remembered timeline must render before the network response');
  await pending;
  await Promise.resolve();
  release({ ok: true, value: [{ id: 'm1', conversation_id: 'c1', body: 'fresh', created_at: '2026-11-13T10:00:00Z' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.rows[0].body, 'fresh');
});

test('a timed-out history refresh falls back to the remembered direct-message snapshot', async () => {
  const f = fixture();
  f.controller.getUser = () => ({ id: 'u1' });
  await f.controller.loadLatest();
  f.controller.requestTimeoutMs = 100;
  f.controller.repository.getLatest = () => new Promise(() => {});
  const rows = await f.controller.loadLatest();
  assert.equal(rows[0].id, 'm1');
  assert.equal(f.controller.offlineFallback, false, 'cached history should return before network timeout');
  await new Promise(resolve => setTimeout(resolve, 130));
  assert.equal(f.controller.offlineFallback, true, 'background timeout should mark the cached view as offline');
});


test('a history request cannot publish account A messages after switching to account B in the same conversation', async () => {
  let user = { id: 'account-a' };
  let release;
  let rows = [];
  let renders = 0;
  const conversation = { id: 'shared-conversation-id', type: 'direct' };
  const controller = new MessageTimelineController({
    repository: { async getLatest() { return new Promise(resolve => { release = resolve; }); } },
    getConversation: () => conversation,
    getMessages: () => rows,
    setMessages: value => { rows = value; },
    getUser: () => user,
    render: async () => { renders += 1; },
    logger: { warn() {} }
  });
  const pending = controller.loadLatest();
  await Promise.resolve();
  user = { id: 'account-b' };
  release({ ok: true, value: [{ id: 'private-a', conversation_id: conversation.id, body: 'account A private message', created_at: '2026-12-20T10:00:00Z' }] });
  await pending;
  assert.deepEqual(rows, []);
  assert.equal(renders, 0);
});

test('a cached background refresh cannot overwrite the current account after an account switch', async () => {
  let user = { id: 'account-a' };
  let rows = [{ id: 'cached-a', conversation_id: 'same-id', body: 'account A cache', created_at: '2026-12-20T10:00:00Z' }];
  let release;
  let renders = 0;
  const conversation = { id: 'same-id', type: 'direct' };
  const controller = new MessageTimelineController({
    repository: { async getLatest() { return new Promise(resolve => { release = resolve; }); } },
    getConversation: () => conversation,
    getMessages: () => rows,
    setMessages: value => { rows = value; },
    getUser: () => user,
    render: async () => { renders += 1; },
    logger: { warn() {} }
  });
  controller.rememberRows(conversation, rows, 'account-a');
  await controller.loadLatest();
  assert.equal(renders, 1);
  user = { id: 'account-b' };
  release({ ok: true, value: [{ id: 'fresh-a', conversation_id: conversation.id, body: 'private account A refresh', created_at: '2026-12-20T10:01:00Z' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(rows[0].id, 'cached-a');
  assert.equal(renders, 1);
});

test('Realtime subscription is rebound for a new account even when the conversation id is unchanged', async () => {
  let user = { id: 'account-a' };
  const f = fixture();
  f.controller.getUser = () => user;
  const attached = [];
  let removed = 0;
  f.controller.repository.client.channel = name => {
    attached.push(name);
    return { on() { return this; }, subscribe() { return this; } };
  };
  f.controller.repository.client.removeChannel = async () => { removed += 1; };
  await f.controller.subscribe();
  user = { id: 'account-b' };
  await f.controller.subscribe();
  assert.deepEqual(attached, ['rim-message-timeline-c1', 'rim-message-timeline-c1']);
  assert.equal(removed, 1);
  assert.equal(f.controller.channelUserId, 'account-b');
});


test('a stale history failure after account switch is ignored instead of surfacing in the new session', async () => {
  let user = { id: 'account-a' };
  let release;
  let rows = [];
  const conversation = { id: 'same-conversation', type: 'direct' };
  const controller = new MessageTimelineController({
    repository: { async getLatest() { return new Promise(resolve => { release = resolve; }); } },
    getConversation: () => conversation,
    getMessages: () => rows,
    setMessages: value => { rows = value; },
    getUser: () => user,
    render: async () => {},
    logger: { warn() {} }
  });
  const pending = controller.loadLatest();
  await Promise.resolve();
  user = { id: 'account-b' };
  release({ ok: false, error: new Error('permission denied for account A') });
  await assert.doesNotReject(pending);
  assert.deepEqual(rows, []);
});

test('E2E local-history refresh cannot commit after account changes during local-store read', async () => {
  let user = { id: 'account-a' };
  let release;
  let rows = [{ id: 'old', conversation_id: 'secret', body: 'old' }];
  const conversation = { id: 'secret', type: 'direct', is_secret: true, e2e_mode: 'required' };
  const controller = new MessageTimelineController({
    repository: {},
    getConversation: () => conversation,
    getMessages: () => rows,
    setMessages: value => { rows = value; },
    getUser: () => user,
    loadLocalMessages: () => new Promise(resolve => { release = resolve; }),
    render: async () => {},
    logger: { warn() {} }
  });
  const pending = controller.refreshLocalMessages('secret');
  await Promise.resolve();
  user = { id: 'account-b' };
  release([{ messageId: 'private-a', conversationId: 'secret', senderId: 'account-a', body: 'private A', timestamp: Date.now() }]);
  const result = await pending;
  assert.deepEqual(result, []);
  assert.deepEqual(rows, [{ id: 'old', conversation_id: 'secret', body: 'old' }]);
});


test('offline cache persistence stops when the authenticated account changes during IndexedDB read', async () => {
  let user = { id: 'account-a' };
  let releaseRead;
  let writes = 0;
  const controller = new MessageTimelineController({
    repository: {},
    getConversation: () => ({ id: 'chat-a', type: 'direct', e2e_mode: 'off' }),
    getMessages: () => [],
    setMessages() {},
    getUser: () => user,
    offlineCache: {
      read: () => new Promise(resolve => { releaseRead = resolve; }),
      async write() { writes += 1; return true; }
    },
    render: async () => {},
    logger: { warn() {} }
  });
  const pending = controller.persistOfflineRows([{ id: 'message-a', body: 'private A' }], controller.getConversation(), 'account-a');
  await Promise.resolve();
  user = { id: 'account-b' };
  releaseRead([]);
  assert.equal(await pending, false);
  assert.equal(writes, 0);
});


test('loadOlder leaves scroll restoration to the message renderer', async () => {
  const f = fixture();
  const box = { scrollHeight: 900, scrollTop: 120 };
  f.controller.documentRef = { getElementById: id => id === 'messages' ? box : null };
  f.controller.setMessages([{ id: 'm2', conversation_id: 'c1', created_at: '2026-11-14T10:00:00Z' }]);
  f.controller.hasOlder = true;
  f.controller.repository.getBefore = async () => ({
    ok: true,
    value: [{ id: 'm1', conversation_id: 'c1', created_at: '2026-11-13T10:00:00Z' }]
  });
  f.controller.render = async () => { box.scrollTop = 42; };
  await f.controller.loadOlder();
  assert.equal(box.scrollTop, 42, 'the timeline controller must not apply a second height-based correction');
});

test('loadNewer leaves scroll restoration to the message renderer', async () => {
  const f = fixture();
  const box = { scrollHeight: 900, scrollTop: 120 };
  f.controller.documentRef = { getElementById: id => id === 'messages' ? box : null };
  f.controller.setMessages([{ id: 'm1', conversation_id: 'c1', created_at: '2026-11-13T10:00:00Z' }]);
  f.controller.hasNewer = true;
  f.controller.repository.getAfter = async () => ({
    ok: true,
    value: [{ id: 'm2', conversation_id: 'c1', created_at: '2026-11-14T10:00:00Z' }]
  });
  f.controller.render = async () => { box.scrollTop = 42; };
  await f.controller.loadNewer();
  assert.equal(box.scrollTop, 42, 'the timeline controller must not apply a second height-based correction');
});


test('stale Realtime catch-up cannot overwrite the current timeline after its subscription epoch changes', async () => {
  const f = fixture();
  let release;
  f.controller.repository.getLatest = () => new Promise(resolve => { release = resolve; });
  const subscriptionEpoch = f.controller.subscriptionEpoch;
  const pending = f.controller.catchUp('c1', '', subscriptionEpoch);
  await Promise.resolve();
  f.controller.setMessages([{ id: 'current', conversation_id: 'c1', body: 'new state', created_at: '2026-11-13T10:02:00Z' }]);
  await f.controller.detachSubscription();
  release({ ok: true, value: [{ id: 'stale', conversation_id: 'c1', body: 'stale catch-up', created_at: '2026-11-13T10:01:00Z' }] });
  await pending;
  assert.deepEqual(f.rows.map(row => row.id), ['current']);
});


test('stale catch-up cannot commit after asynchronous local E2E history reconciliation', async () => {
  const f = fixture();
  f.conversation = { id: 'c1', type: 'direct', e2e_mode: 'required' };
  f.controller.getUser = () => ({ id: 'u1' });
  f.controller.repository.getLatest = async () => ({
    ok: true,
    value: [{ id: 'server-row', conversation_id: 'c1', body: 'server', created_at: '2026-11-13T10:00:00Z' }]
  });
  let releaseLocal;
  let markLocalStarted;
  const localStarted = new Promise(resolve => { markLocalStarted = resolve; });
  f.controller.loadLocalMessages = () => {
    markLocalStarted();
    return new Promise(resolve => { releaseLocal = resolve; });
  };
  const epoch = f.controller.subscriptionEpoch;
  const pending = f.controller.catchUp('c1', 'u1', epoch);
  await localStarted;
  f.controller.setMessages([{ id: 'current', conversation_id: 'c1', body: 'current state', created_at: '2026-11-13T10:02:00Z' }]);
  await f.controller.detachSubscription();
  releaseLocal([]);
  await pending;
  assert.deepEqual(f.rows.map(row => row.id), ['current']);
});

test('realtime catch-up paginates every page after a long offline interval', async () => {
  const f = fixture();
  f.controller.pageSize = 2;
  f.controller.setMessages([
    { id: 'm1', conversation_id: 'c1', body: 'existing', created_at: '2026-11-13T10:00:00Z' }
  ]);
  let afterCalls = 0;
  f.controller.repository.getLatest = async () => ({
    ok: true,
    value: [{ id: 'm1', conversation_id: 'c1', body: 'refreshed', created_at: '2026-11-13T10:00:00Z' }]
  });
  f.controller.repository.getAfter = async (_id, cursor, options) => {
    afterCalls += 1;
    assert.equal(options.limit, 2);
    if (afterCalls === 1) {
      assert.equal(cursor.id, 'm1');
      return { ok: true, value: [
        { id: 'm2', conversation_id: 'c1', body: 'two', created_at: '2026-11-13T10:01:00Z' },
        { id: 'm3', conversation_id: 'c1', body: 'three', created_at: '2026-11-13T10:02:00Z' }
      ] };
    }
    assert.equal(cursor.id, 'm3');
    return { ok: true, value: [
      { id: 'm4', conversation_id: 'c1', body: 'four', created_at: '2026-11-13T10:03:00Z' }
    ] };
  };
  await f.controller.catchUp('c1');
  assert.equal(afterCalls, 2);
  assert.deepEqual(f.rows.map(row => row.id), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(f.rows[0].body, 'refreshed');
  assert.equal(f.controller.hasNewer, false);
});

test('realtime catch-up stops safely when a cursor does not advance', async () => {
  const f = fixture();
  f.controller.pageSize = 1;
  f.controller.setMessages([
    { id: 'm1', conversation_id: 'c1', body: 'existing', created_at: '2026-11-13T10:00:00Z' }
  ]);
  let calls = 0;
  f.controller.repository.getLatest = async () => ({ ok: true, value: [] });
  f.controller.repository.getAfter = async () => {
    calls += 1;
    return { ok: true, value: [
      { id: 'm1', conversation_id: 'c1', body: 'same cursor', created_at: '2026-11-13T10:00:00Z' }
    ] };
  };
  await f.controller.catchUp('c1');
  assert.equal(calls, 1);
  assert.equal(f.rows.length, 1);
});


test('reconnect refreshes every visible server row so older missed edits and tombstones reconcile', async () => {
  const f = fixture();
  f.controller.pageSize = 1;
  f.controller.setMessages([
    { id: 'm1', conversation_id: 'c1', body: 'old visible text', created_at: '2026-11-13T09:00:00Z' },
    { id: 'm2', conversation_id: 'c1', body: 'newest', created_at: '2026-11-13T10:00:00Z' }
  ]);
  let refreshedIds = [];
  f.controller.repository.getLatest = async () => ({ ok: true, value: [
    { id: 'm2', conversation_id: 'c1', body: 'newest', created_at: '2026-11-13T10:00:00Z' }
  ] });
  f.controller.repository.getByIds = async (_conversationId, ids) => {
    refreshedIds = [...ids];
    return { ok: true, value: [
      { id: 'm1', conversation_id: 'c1', body: '', deleted_at: '2026-11-13T10:01:00Z', created_at: '2026-11-13T09:00:00Z' },
      { id: 'm2', conversation_id: 'c1', body: 'newest', created_at: '2026-11-13T10:00:00Z' }
    ] };
  };
  await f.controller.catchUp('c1');
  assert.deepEqual(refreshedIds, ['m1', 'm2']);
  assert.equal(f.rows.find(row => row.id === 'm1').deleted_at, '2026-11-13T10:01:00Z');
  assert.equal(f.rows.find(row => row.id === 'm1').body, '');
});

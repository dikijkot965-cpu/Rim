import test from 'node:test';
import assert from 'node:assert/strict';
import { compareMessages, mergeMessageEvent, messageCursor, MessageRepository } from '../src/infrastructure/supabase/message-repository.js';

test('message cursor is stable and rejects incomplete records', () => {
  assert.deepEqual(messageCursor({ id: 'm2', created_at: '2026-11-12T10:00:00Z' }), { id: 'm2', created_at: '2026-11-12T10:00:00Z' });
  assert.equal(messageCursor({ id: 'm1' }), null);
});

test('message ordering uses timestamp then id as deterministic tie-breaker', () => {
  const rows = [{ id: 'b', created_at: '2026-11-12T10:00:00Z' }, { id: 'a', created_at: '2026-11-12T10:00:00Z' }];
  assert.deepEqual(rows.sort(compareMessages).map(x => x.id), ['a', 'b']);
});

test('Realtime INSERT, UPDATE and DELETE merge without duplicates', () => {
  const initial = [{ id: 'a', body: 'one', created_at: '2026-11-12T10:00:00Z' }];
  const inserted = mergeMessageEvent(initial, { eventType: 'INSERT', new: { id: 'b', body: 'two', created_at: '2026-11-12T10:01:00Z' } });
  assert.equal(inserted.length, 2);
  assert.equal(mergeMessageEvent(inserted, { eventType: 'INSERT', new: { id: 'b', body: 'two', created_at: '2026-11-12T10:01:00Z' } }).length, 2);
  const updated = mergeMessageEvent(inserted, { eventType: 'UPDATE', new: { id: 'b', body: 'edited' } });
  assert.equal(updated[1].body, 'edited');
  assert.deepEqual(mergeMessageEvent(updated, { eventType: 'DELETE', old: { id: 'a' } }).map(x => x.id), ['b']);
  assert.equal(mergeMessageEvent(initial, { eventType: 'UPDATE', new: { id: 'not-loaded', body: 'x' } }), initial);
});

test('latest message query fetches newest bounded page and returns chronological order', async () => {
  const state = { calls: [] };
  const rows = [{ id: 'new', created_at: '2026-11-12T10:02:00Z' }, { id: 'old', created_at: '2026-11-12T10:01:00Z' }];
  const query = {
    select(v) { state.select = v; return this; }, eq(...v) { state.calls.push(['eq', ...v]); return this; },
    order(...v) { state.calls.push(['order', ...v]); return this; }, limit(v) { state.limit = v; return Promise.resolve({ data: rows, error: null }); }
  };
  const repo = new MessageRepository({ from: table => { state.table = table; return query; } }, { pageSize: 50 });
  const result = await repo.getLatest('conversation-1');
  assert.equal(result.ok, true);
  assert.equal(state.table, 'chat_messages');
  assert.equal(state.limit, 50);
  assert.deepEqual(result.value.map(x => x.id), ['old', 'new']);
  assert.deepEqual(state.calls.filter(x => x[0] === 'order').map(x => x[1]), ['created_at', 'id']);
});

test('older page query uses the stable composite cursor and returns chronological order', async () => {
  const state = { calls: [] };
  const rows = [
    { id: 'older-2', created_at: '2026-11-12T09:59:00Z' },
    { id: 'older-1', created_at: '2026-11-12T09:58:00Z' }
  ];
  const query = {
    select() { return this; }, eq(...v) { state.calls.push(['eq', ...v]); return this; },
    or(v) { state.cursor = v; return this; }, order(...v) { state.calls.push(['order', ...v]); return this; },
    limit(v) { state.limit = v; return Promise.resolve({ data: rows, error: null }); }
  };
  const repo = new MessageRepository({ from: table => { state.table = table; return query; } });
  const result = await repo.getBefore('conversation-1', { created_at: '2026-11-12T10:00:00Z', id: 'cursor-id' });
  assert.equal(result.ok, true);
  assert.match(state.cursor, /created_at\.lt\./);
  assert.match(state.cursor, /id\.lt\.cursor-id/);
  assert.deepEqual(result.value.map(x => x.id), ['older-1', 'older-2']);
  assert.equal(state.limit, 50);
});

test('message edit and delete queries are scoped by message, author and conversation', async () => {
  const calls = [];
  const query = {
    update(value) { calls.push(['update', value]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    select(value) { calls.push(['select', value]); return this; },
    maybeSingle() { return Promise.resolve({ data: { id: 'm1' }, error: null }); }
  };
  const repository = new MessageRepository({ from: table => { calls.push(['from', table]); return query; } });
  assert.equal((await repository.update('m1', 'u1', 'edited', 'c1')).ok, true);
  assert.equal((await repository.remove('m1', 'u1', 'c1')).ok, true);
  const filters = calls.filter(call => call[0] === 'eq');
  assert.deepEqual(filters, [
    ['eq', 'id', 'm1'], ['eq', 'sender_id', 'u1'], ['eq', 'conversation_id', 'c1'],
    ['eq', 'id', 'm1'], ['eq', 'sender_id', 'u1'], ['eq', 'conversation_id', 'c1']
  ]);
  const updates = calls.filter(call => call[0] === 'update').map(call => call[1]);
  assert.deepEqual(updates[0], { body: 'edited' });
  assert.ok(updates[1].deleted_at, 'delete must write a server-managed tombstone request');
  assert.ok(calls.some(call => call[0] === 'select' && call[1] === 'id,deleted_at'));
});


test('offline replay uses an idempotent upsert and resolves the existing row on retry', async () => {
  const calls = [];
  const insertQuery = {
    upsert(payload, options) { calls.push(['upsert', payload, options]); return this; },
    select(fields) { calls.push(['select', fields]); return this; },
    maybeSingle() { return Promise.resolve({ data: null, error: null }); }
  };
  const lookupQuery = {
    select(fields) { calls.push(['lookup-select', fields]); return this; },
    eq(key, value) { calls.push(['lookup-eq', key, value]); return this; },
    single() { return Promise.resolve({ data: { id: 'server-message-1', conversation_id: 'c1', sender_id: 'user-1', body: 'same payload', forwarded_hide_sender: false, client_message_id: 'obx_stable' }, error: null }); }
  };
  let fromCalls = 0;
  const repo = new MessageRepository({ from(table) {
    assert.equal(table, 'chat_messages');
    fromCalls += 1;
    return fromCalls === 1 ? insertQuery : lookupQuery;
  } });
  const result = await repo.insert({ sender_id: 'user-1', conversation_id: 'c1', body: 'same payload', client_message_id: 'obx_stable' });
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'server-message-1');
  assert.deepEqual(calls[0][2], { onConflict: 'sender_id,client_message_id', ignoreDuplicates: true });
  assert.ok(calls.some(call => call[0] === 'lookup-eq' && call[1] === 'client_message_id' && call[2] === 'obx_stable'));
  assert.equal(result.value.client_message_id, 'obx_stable');
});

test('getAfter uses the stable composite cursor and chronological ordering', async () => {
  const calls = [];
  const query = {
    select() { return this; }, eq(...args) { calls.push(['eq', ...args]); return this; },
    or(value) { calls.push(['or', value]); return this; },
    order(...args) { calls.push(['order', ...args]); return this; },
    limit(value) { calls.push(['limit', value]); return Promise.resolve({ data: [{ id: 'newer', created_at: '2026-11-12T10:01:00Z' }], error: null }); }
  };
  const repository = new MessageRepository({ from: () => query });
  const result = await repository.getAfter('c1', { id: 'cursor-id', created_at: '2026-11-12T10:00:00Z' });
  assert.equal(result.ok, true);
  assert.match(calls.find(row => row[0] === 'or')[1], /id\.gt\.cursor-id/);
  assert.deepEqual(calls.filter(row => row[0] === 'order').map(row => row[1]), ['created_at', 'id']);
});

test('ambiguous send reconciliation is scoped by client ID, sender and conversation', async () => {
  const calls = [];
  const query = {
    select(fields) { calls.push(['select', fields]); return this; },
    eq(column, value) { calls.push(['eq', column, value]); return this; },
    maybeSingle() {
      return Promise.resolve({ data: {
        id: 'm-timeout', client_message_id: 'stable-timeout',
        sender_id: 'u1', conversation_id: 'c1',
        image_path: 'u1/c1/stable-timeout.png'
      }, error: null });
    }
  };
  const repository = new MessageRepository({ from(table) { calls.push(['from', table]); return query; } });
  const result = await repository.getByClientMessageId('stable-timeout', 'u1', 'c1');
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'm-timeout');
  assert.deepEqual(calls.filter(row => row[0] === 'eq'), [
    ['eq', 'client_message_id', 'stable-timeout'],
    ['eq', 'sender_id', 'u1'],
    ['eq', 'conversation_id', 'c1']
  ]);
});

test('message repository timeout helper rejects stalled PostgREST requests', async () => {
  const repository = new MessageRepository({});
  await assert.rejects(() => repository.requestWithTimeout(new Promise(() => {}), 10), /время ожидания/);
});

test('server-side conversation search is blocked unless the scope is explicitly plaintext', async () => {
  const calls = [];
  const scopeQuery = {
    select() { return this; }, eq(...args) { calls.push(['scope-eq', ...args]); return this; },
    maybeSingle() { return Promise.resolve({ data: { id: 'c1', e2e_mode: 'required' }, error: null }); }
  };
  const repository = new MessageRepository({ from(table) { calls.push(['from', table]); return scopeQuery; } });
  const result = await repository.searchInConversation('c1', 'secret');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /E2E/);
  assert.deepEqual(calls.filter(row => row[0] === 'from').map(row => row[1]), ['conversations']);
});

test('plaintext conversation search escapes LIKE wildcards and stays conversation-scoped', async () => {
  const calls = [];
  const scopeQuery = {
    select() { return this; }, eq(...args) { calls.push(['scope-eq', ...args]); return this; },
    maybeSingle() { return Promise.resolve({ data: { id: 'c1', e2e_mode: 'off' }, error: null }); }
  };
  const messageQuery = {
    select(fields) { calls.push(['select', fields]); return this; },
    eq(...args) { calls.push(['eq', ...args]); return this; },
    ilike(...args) { calls.push(['ilike', ...args]); return this; },
    order(...args) { calls.push(['order', ...args]); return this; },
    limit(value) { calls.push(['limit', value]); return Promise.resolve({ data: [{ id: 'm1', body: 'literal %_ value' }], error: null }); }
  };
  const repository = new MessageRepository({ from(table) { calls.push(['from', table]); return table === 'conversations' ? scopeQuery : messageQuery; } });
  const result = await repository.searchInConversation('c1', ' %_ ', { limit: 12 });
  assert.equal(result.ok, true);
  assert.equal(result.value[0].id, 'm1');
  assert.ok(calls.some(row => row[0] === 'eq' && row[1] === 'conversation_id' && row[2] === 'c1'));
  assert.ok(calls.some(row => row[0] === 'ilike' && row[1] === 'body' && row[2] === '%\\%\\_%'));
  assert.ok(calls.some(row => row[0] === 'limit' && row[1] === 12));
});

test('getAround loads a bounded chronological window around a search hit', async () => {
  const calls = [];
  const makeQuery = (kind) => ({
    select() { return this; }, eq(...args) { calls.push([kind, 'eq', ...args]); return this; },
    or(value) { calls.push([kind, 'or', value]); return this; },
    order(...args) { calls.push([kind, 'order', ...args]); return this; },
    limit(value) { calls.push([kind, 'limit', value]); return Promise.resolve({ data: kind === 'before'
      ? [{ id: 'm0', created_at: '2026-11-12T09:59:00Z' }]
      : [{ id: 'm2', created_at: '2026-11-12T10:01:00Z' }], error: null }); }
  });
  let queryNo = 0;
  const repository = new MessageRepository({ from(table) { assert.equal(table, 'chat_messages'); return makeQuery(queryNo++ === 0 ? 'before' : 'after'); } });
  const result = await repository.getAround('c1', { id: 'm1', conversation_id: 'c1', created_at: '2026-11-12T10:00:00Z', body: 'hit' }, { limit: 20 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.rows.map(row => row.id), ['m0', 'm1', 'm2']);
  assert.equal(result.value.hasOlder, false);
  assert.ok(calls.some(row => row[0] === 'before' && row[1] === 'or' && /id\.lt\.m1/.test(row[2])));
  assert.ok(calls.some(row => row[0] === 'after' && row[1] === 'or' && /id\.gt\.m1/.test(row[2])));
});


test('message repository applies its configured timeout to write operations', async () => {
  const stalled = () => new Promise(() => {});
  const query = {
    upsert() { return this; },
    insert() { return this; },
    update() { return this; },
    delete() { return this; },
    select() { return this; },
    eq() { return this; },
    maybeSingle: stalled,
    single: stalled
  };
  const repository = new MessageRepository({ from: () => query }, { requestTimeoutMs: 5 });

  const results = await Promise.all([
    repository.insert({ sender_id: 'u1', conversation_id: 'c1', body: 'offline retry', client_message_id: 'stable-1' }),
    repository.insert({ sender_id: 'u1', conversation_id: 'c1', body: 'ordinary message' }),
    repository.update('m1', 'u1', 'edited', 'c1'),
    repository.remove('m1', 'u1', 'c1'),
    repository.react({ messageId: 'm1', userId: 'u1', emoji: '👍' })
  ]);

  for (const result of results) {
    assert.equal(result.ok, false);
    assert.match(result.error.message, /время ожидания/);
  }
});

test('message repository falls back to the default timeout for invalid timeout configuration', async () => {
  const repository = new MessageRepository({}, { requestTimeoutMs: 0 });
  assert.equal(repository.requestTimeoutMs, 12000);
});


test('getByIds refreshes all requested rows in conversation-scoped batches of at most 100', async () => {
  const calls = [];
  const query = {
    select(value) { calls.push(['select', value]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    in(key, values) {
      calls.push(['in', key, [...values]]);
      return Promise.resolve({ data: values.map(id => ({ id, conversation_id: 'c1', body: 'fresh', created_at: '2026-11-12T10:00:00Z' })), error: null });
    }
  };
  const repository = new MessageRepository({ from: table => {
    assert.equal(table, 'chat_messages');
    return query;
  } });
  const ids = Array.from({ length: 101 }, (_, index) => 'm' + index);
  const result = await repository.getByIds('c1', ids);
  assert.equal(result.ok, true);
  assert.equal(result.value.length, 101);
  const batches = calls.filter(call => call[0] === 'in');
  assert.equal(batches.length, 2);
  assert.equal(batches[0][2].length, 100);
  assert.equal(batches[1][2].length, 1);
  assert.ok(calls.filter(call => call[0] === 'eq').every(call => call[1] === 'conversation_id' && call[2] === 'c1'));
});


test('remove tombstones a message and deletes its owned chat-file objects after capturing paths', async () => {
  const calls = [];
  const client = {
    from(table) {
      if (table === 'chat_messages') {
        return {
          select(columns) { calls.push(['select-message', columns]); return this; },
          update(values) { calls.push(['update-message', values]); return this; },
          eq() { return this; },
          maybeSingle() {
            if (calls.some(call => call[0] === 'update-message')) {
              return Promise.resolve({ data: { id: 'm1', deleted_at: '2026-12-30T10:00:00Z' }, error: null });
            }
            return Promise.resolve({ data: { image_path: 'u1/c1/image.jpg' }, error: null });
          }
        };
      }
      if (table === 'chat_message_attachments') {
        return {
          select() { return this; },
          eq() { return Promise.resolve({ data: [{ storage_path: 'u1/c1/file.pdf' }, { storage_path: 'u1/c1/voice.ogg' }], error: null }); }
        };
      }
      throw new Error('unexpected table ' + table);
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'chat-files');
        return { remove: async paths => { calls.push(['storage-remove', [...paths]]); return { data: [], error: null }; } };
      }
    }
  };
  const repository = new MessageRepository(client);
  const result = await repository.remove('m1', 'u1', 'c1');
  assert.equal(result.ok, true);
  assert.deepEqual(calls.find(call => call[0] === 'update-message')[1] && Object.keys(calls.find(call => call[0] === 'update-message')[1]), ['deleted_at']);
  assert.deepEqual(calls.find(call => call[0] === 'storage-remove')[1].sort(), [
    'u1/c1/file.pdf', 'u1/c1/image.jpg', 'u1/c1/voice.ogg'
  ]);
});

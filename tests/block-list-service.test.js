import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockListService } from '../src/application/block-list-service.js';

function fakeClient({ rows = [], profiles = [], lookup = null, insertError = null, profileError = null, listError = null } = {}) {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        return {
          select(columns) { calls.push(['select', table, columns]); return this; },
          eq(column, value) { calls.push(['eq', table, column, value]); return this; },
          in: async (column, values) => { calls.push(['in', table, column, values]); return { data: profiles, error: profileError }; },
          order: async (column, options) => { calls.push(['order', table, column, options]); return { data: rows, error: listError }; },
          maybeSingle: async () => ({ data: lookup, error: profileError }),
          insert: async value => { calls.push(['insert', table, value]); return { error: insertError }; },
          delete() { calls.push(['delete', table]); return this; },
          then: undefined
        };
      }
    }
  };
}

test('block-list rejects unauthenticated and missing-client operations without throwing', async () => {
  const unauthenticated = new BlockListService({ client: {}, getUser: () => null });
  assert.equal((await unauthenticated.list()).ok, false);
  const unavailable = new BlockListService({ getUser: () => ({ id: 'u1' }) });
  assert.equal((await unavailable.list()).ok, false);
  assert.equal((await unavailable.addByUsername('other')).ok, false);
  assert.equal((await unavailable.remove('u2')).ok, false);
});

test('addByUsername rejects self-block', async () => {
  const { client } = fakeClient({ lookup: { id: 'u1', username: 'me' } });
  const result = await new BlockListService({ client, getUser: () => ({ id: 'u1' }) }).addByUsername('me');
  assert.equal(result.ok, false);
});

test('list loads owner-scoped rows and deduplicated profile IDs', async () => {
  const { client, calls } = fakeClient({
    rows: [{ blocked_id: 'u2' }, { blocked_id: 'u2' }, { blocked_id: 'u3' }],
    profiles: [{ id: 'u2', username: 'two' }, { id: 'u3', username: 'three' }]
  });
  const result = await new BlockListService({ client, getUser: () => ({ id: 'u1' }) }).list();
  assert.equal(result.ok, true);
  assert.deepEqual(calls.find(call => call[0] === 'eq'), ['eq', 'user_blocks', 'blocker_id', 'u1']);
  assert.deepEqual(calls.find(call => call[0] === 'in'), ['in', 'profiles', 'id', ['u2', 'u3']]);
});

test('list converts rejected Supabase requests and profile errors into Result failures', async () => {
  const rejected = new BlockListService({
    client: { from() { return { select() { return this; }, eq() { return this; }, order: async () => { throw new Error('offline'); } }; } },
    getUser: () => ({ id: 'u1' })
  });
  assert.match((await rejected.list()).error.message, /offline/);
  const { client } = fakeClient({ rows: [{ blocked_id: 'u2' }], profileError: { message: 'profile denied' } });
  assert.equal((await new BlockListService({ client, getUser: () => ({ id: 'u1' }) }).list()).ok, false);
});

test('addByUsername treats PostgreSQL unique violation as idempotent', async () => {
  const { client, calls } = fakeClient({
    lookup: { id: 'u2', username: 'other' },
    insertError: { code: '23505', message: 'duplicate key value violates unique constraint' }
  });
  const service = new BlockListService({ client, getUser: () => ({ id: 'u1' }), notify() {} });
  service.open = async () => ({ ok: true, value: { rows: [], profiles: {} } });
  assert.equal((await service.addByUsername('@other')).ok, true);
  assert.ok(calls.some(call => call[0] === 'insert' && call[2].blocker_id === 'u1' && call[2].blocked_id === 'u2'));
});

test('addByUsername rejects non-duplicate insert failures', async () => {
  const { client } = fakeClient({ lookup: { id: 'u2', username: 'other' }, insertError: { code: '42501', message: 'denied' } });
  assert.equal((await new BlockListService({ client, getUser: () => ({ id: 'u1' }) }).addByUsername('other')).ok, false);
});

test('remove deletes only the current user\'s block row', async () => {
  const calls = [];
  const client = {
    from(table) {
      return {
        delete() { calls.push(['delete', table]); return this; },
        eq(column, value) { calls.push(['eq', table, column, value]); return this; },
        then(resolve) { return Promise.resolve({ error: null }).then(resolve); }
      };
    }
  };
  const service = new BlockListService({ client, getUser: () => ({ id: 'u1' }) });
  service.open = async () => ({ ok: true, value: { rows: [], profiles: {} } });
  assert.equal((await service.remove('u2')).ok, true);
  assert.ok(calls.some(call => call[0] === 'eq' && call[2] === 'blocker_id' && call[3] === 'u1'));
  assert.ok(calls.some(call => call[0] === 'eq' && call[2] === 'blocked_id' && call[3] === 'u2'));
});

test('modal escapes untrusted profile fields and releases delegated listener', async () => {
  let html = '';
  let clickHandler = null;
  let removed = 0;
  const root = {
    addEventListener(type, handler) { if (type === 'click') clickHandler = handler; },
    removeEventListener(type, handler) { if (type === 'click' && handler === clickHandler) removed += 1; }
  };
  const service = new BlockListService({
    client: {}, getUser: () => ({ id: 'u1' }),
    showModal(value) { html = value; },
    windowRef: { document: { getElementById: id => id === 'modalRoot' ? root : null } }
  });
  service.list = async () => ({ ok: true, value: { rows: [{ blocked_id: 'u2"><img src=x>' }], profiles: { 'u2"><img src=x>': { display_name: '<img src=x>', username: 'a&b' } } } });
  await service.open();
  assert.doesNotMatch(html, /<img src=x>/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.equal(typeof clickHandler, 'function');
  service.dispose();
  assert.equal(removed, 1);
});

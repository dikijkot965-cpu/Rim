import test from 'node:test';
import assert from 'node:assert/strict';
import { ProfileRepository } from '../src/infrastructure/supabase/profile-repository.js';

function createClient({ rows = [], single = null, failure = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const state = { table, filters: [] };
      const query = {
        select(columns) { state.columns = columns; return this; },
        in(column, values) { state.filters.push([column, values]); calls.push(state); return Promise.resolve({ data: rows, error: failure }); },
        eq(column, value) { state.filters.push([column, value]); return this; },
        maybeSingle() { calls.push(state); return Promise.resolve({ data: single, error: failure }); }
      };
      return query;
    }
  };
}

test('profile repository deduplicates ids and returns an id-indexed projection', async () => {
  const client = createClient({ rows: [
    { id: 'u1', username: 'alpha', display_name: 'Alpha' },
    { id: 'u2', username: 'beta', display_name: 'Beta' }
  ] });
  const result = await new ProfileRepository(client).getByIds(['u1', null, 'u1', 2, '']);
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result.value).sort(), ['2', 'u1', 'u2']);
  assert.deepEqual(client.calls[0].filters, [['id', ['u1', '2']]]);
  assert.equal(client.calls[0].columns, 'id,username,display_name,avatar_url,avatar_path,bio,name_color,cover_path,profile_visibility,show_online');
});

test('profile repository does not issue a query for an empty id set', async () => {
  const client = createClient();
  const result = await new ProfileRepository(client).getByIds([null, '', undefined]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, {});
  assert.equal(client.calls.length, 0);
});

test('profile repository normalizes username and returns a single profile', async () => {
  const client = createClient({ single: { id: 'u1', username: 'alice' } });
  const result = await new ProfileRepository(client).getByUsername(' @@ALICE ');
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'u1');
  assert.deepEqual(client.calls[0].filters, [['username', 'alice']]);
});

test('profile repository rejects blank and missing usernames', async () => {
  const client = createClient();
  const repository = new ProfileRepository(client);
  const blank = await repository.getByUsername(' @@ ');
  const missing = await repository.getByUsername('alice');
  assert.equal(blank.ok, false);
  assert.equal(missing.ok, false);
  assert.match(String(missing.error.message), /Пользователь не найден/);
});

test('profile repository preserves database errors and catches rejected queries', async () => {
  const databaseError = new Error('database unavailable');
  const failed = await new ProfileRepository(createClient({ failure: databaseError })).getByIds(['u1']);
  assert.equal(failed.ok, false);
  assert.equal(failed.error, databaseError);

  const throwingClient = { from() { throw new Error('client unavailable'); } };
  const thrown = await new ProfileRepository(throwingClient).getByIds(['u1']);
  assert.equal(thrown.ok, false);
  assert.match(String(thrown.error.message), /client unavailable/);
});

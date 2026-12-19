import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageRepository } from '../src/infrastructure/supabase/message-repository.js';

function clientFor({ existing = null, deleteResult = { message_id: 'm1' }, insertError = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      assert.equal(table, 'message_reactions');
      const query = {
        select(value) { calls.push(['select', value]); return this; },
        eq(key, value) { calls.push(['eq', key, value]); return this; },
        maybeSingle: async () => {
          calls.push(['maybeSingle']);
          return calls.filter(row => row[0] === 'delete').length
            ? { data: deleteResult, error: null }
            : { data: existing, error: null };
        },
        delete() { calls.push(['delete']); return this; },
        insert: async value => { calls.push(['insert', value]); return { error: insertError }; }
      };
      return query;
    }
  };
}

test('reaction tap inserts a new user/message/emoji tuple', async () => {
  const client = clientFor();
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '🎄' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { active: true, emoji: '🎄' });
  assert.ok(client.calls.some(row => row[0] === 'insert' && row[1].emoji === '🎄'));
});

test('tapping an already active reaction removes only that user tuple', async () => {
  const client = clientFor({ existing: { message_id: 'm1' } });
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '🎄' });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value, { active: false, emoji: '🎄' });
  assert.ok(client.calls.some(row => row[0] === 'delete'));
  assert.ok(client.calls.some(row => row[0] === 'eq' && row[1] === 'user_id' && row[2] === 'u1'));
});

test('reaction insertion reports database failures instead of pretending success', async () => {
  const client = clientFor({ insertError: { message: 'offline' } });
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '🎁' });
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'offline');
});

test('reaction removal fails visibly when RLS returns no deleted row', async () => {
  const client = clientFor({ existing: { message_id: 'm1' }, deleteResult: null });
  const repository = new MessageRepository(client);
  const result = await repository.react({ messageId: 'm1', userId: 'u1', emoji: '🎄' });
  assert.equal(result.ok, false);
});

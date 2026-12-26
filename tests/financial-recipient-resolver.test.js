import test from 'node:test';
import assert from 'node:assert/strict';
import { FinancialRecipientResolver } from '../src/application/financial-recipient-resolver.js';

const UUID = '123e4567-e89b-42d3-a456-426614174000';

test('username resolves once to a stable UUID and display identity', async () => {
  const calls = [];
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async username => {
      calls.push(username);
      return { ok: true, value: { id: UUID, username: 'russia', display_name: 'Russia' } };
    } }
  });
  const result = await resolver.resolve('@Russia');
  assert.deepEqual(result, { userId: UUID, username: 'russia', displayName: 'Russia' });
  assert.deepEqual(calls, ['russia']);
  assert.equal(Object.isFrozen(result), true);
});

test('direct UUID is accepted without a username lookup', async () => {
  let calls = 0;
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async () => { calls++; return { ok: false }; } }
  });
  assert.equal((await resolver.resolve(UUID.toUpperCase())).userId, UUID);
  assert.equal(calls, 0);
});

test('invalid usernames and missing profiles fail closed', async () => {
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async () => ({ ok: false, error: new Error('not found') }) }
  });
  await assert.rejects(() => resolver.resolve('@x'), /Username/);
  await assert.rejects(() => resolver.resolve('@missing'), /not found/);
});

test('a username that changed during lookup is rejected', async () => {
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async () => ({
      ok: true, value: { id: UUID, username: 'newname', display_name: 'New name' }
    }) }
  });
  await assert.rejects(() => resolver.resolve('@oldname'), /изменился/);
});

test('a profile without a valid UUID is rejected', async () => {
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async () => ({ ok: true, value: { id: 'not-a-uuid', username: 'russia' } }) }
  });
  await assert.rejects(() => resolver.resolve('@russia'), /UUID/);
});

test('an empty successful lookup returns a controlled missing-profile error', async () => {
  const resolver = new FinancialRecipientResolver({
    profileRepository: { getByUsername: async () => ({ ok: true, value: undefined }) }
  });
  await assert.rejects(() => resolver.resolve('@russia'), /Профиль получателя не найден/);
});

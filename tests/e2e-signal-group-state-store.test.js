import test from 'node:test';
import assert from 'node:assert/strict';
import { RimSignalGroupStateStore } from '../src/security/e2e/signal-group-state-store.js';

function makeStorage() {
  const values = new Map();
  return {
    getMetadata: async key => values.get(key) ?? null,
    setMetadata: async (key, value) => { values.set(key, value); },
    deleteMetadata: async key => { values.delete(key); },
    values
  };
}

test('group store persists master keys, receive records and typed-array group state', async () => {
  const storage = makeStorage();
  const store = new RimSignalGroupStateStore(storage);
  const masterKey = Uint8Array.from({ length: 32 }, (_, index) => index + 1);
  await store.storeMasterKey('group-a', masterKey);
  assert.deepEqual(await store.getMasterKey('group-a'), masterKey);
  await store.updateGroupReceiveRecord('group-a', current => ({
    ...(current || { requiredRevision: 0, source: 'local', init: { attempts: 0, nextAttemptAt: 0 } }),
    requiredRevision: 3
  }));
  assert.deepEqual(await store.getGroupReceiveRecord('group-a'), {
    requiredRevision: 3, source: 'local', init: { attempts: 0, nextAttemptAt: 0 }
  });
  const state = { revision: 3, payload: new Uint8Array([7, 8, 9]) };
  await store.storeGroupStateWithSenderKeyRotationBarrier('group-a', state);
  const restored = await store.getGroupState('group-a');
  assert.equal(restored.revision, 3);
  assert.deepEqual(restored.payload, state.payload);
  assert.equal(await store.getSenderKeyRotationBarrier('group-a'), 3);
  await store.clearSenderKeyRotationBarrier('group-a', 2);
  assert.equal(await store.getSenderKeyRotationBarrier('group-a'), 3);
  await store.clearSenderKeyRotationBarrier('group-a', 3);
  assert.equal(await store.getSenderKeyRotationBarrier('group-a'), null);
  assert.deepEqual(await store.listGroupReceiveRecords(), ['group-a']);
});

test('group store keeps the group index correct under concurrent writes', async () => {
  const storage = makeStorage();
  const store = new RimSignalGroupStateStore(storage);
  await Promise.all(Array.from({ length: 30 }, (_, index) =>
    store.storeMasterKey(`group-${index}`, new Uint8Array(32).fill(index + 1))
  ));
  const ids = await store.listGroupReceiveRecords();
  assert.equal(ids.length, 30);
  for (let index = 0; index < 30; index++) {
    assert.equal((await store.getMasterKey(`group-${index}`))[0], index + 1);
  }
});

test('group store migrates a version-one record without dropping key or state bytes', async () => {
  const storage = makeStorage();
  const key = Uint8Array.from({ length: 32 }, (_, index) => index + 11);
  let binary = '';
  for (const byte of key) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  storage.values.set('open-e2ee:group-state:v1:legacy-group', JSON.stringify({
    version: 1,
    masterKey: { __openE2eeGroupBytes: encoded },
    state: { revision: 1, payload: { __openE2eeGroupBytes: encoded } },
    senderKeyRotationBarrier: 1
  }));
  const store = new RimSignalGroupStateStore(storage);
  assert.deepEqual(await store.getMasterKey('legacy-group'), key);
  assert.deepEqual((await store.getGroupState('legacy-group')).payload, key);
  assert.equal(await store.getSenderKeyRotationBarrier('legacy-group'), 1);
  assert.equal(storage.values.has('open-e2ee:group-state:v1:legacy-group'), false);
  assert.ok(storage.values.has('open-e2ee:group-state:v2:legacy-group'));
});

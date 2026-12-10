import test from 'node:test';
import assert from 'node:assert/strict';
import { SearchController } from '../src/application/search-controller.js';

test('message search discards an in-flight response when the signed-in account changes', async () => {
  let currentUser = { id: 'account-a' };
  let releaseMemberships;
  const membershipResult = new Promise(resolve => { releaseMemberships = resolve; });
  const queriedTables = [];
  const query = {
    select() { return this; },
    eq() { return this; },
    limit() { return membershipResult; }
  };
  const client = {
    from(table) {
      queriedTables.push(table);
      return query;
    }
  };
  const input = { value: 'private phrase' };
  const output = {
    innerHTML: '',
    addEventListener() {},
    removeEventListener() {}
  };
  const documentRef = {
    getElementById(id) {
      if (id === 'rimSearchInput') return input;
      if (id === 'rimSearchResults') return output;
      return null;
    }
  };
  const controller = new SearchController({
    client,
    documentRef,
    windowRef: {},
    getUser: () => currentUser
  });
  controller.kind = 'messages';

  const pending = controller.run();
  await Promise.resolve();
  currentUser = { id: 'account-b' };
  releaseMemberships({
    data: [{ conversation_id: 'conversation-owned-by-a' }],
    error: null
  });
  await pending;

  assert.deepEqual(queriedTables, ['conversation_members']);
  assert.match(output.innerHTML, /Учётная запись изменилась/);
  assert.doesNotMatch(output.innerHTML, /conversation-owned-by-a|private phrase/);
  controller.dispose();
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageSearchController } from '../src/application/message-search-controller.js';

function createHarness({ query, conversation, repository, e2eMessageStore }) {
  const input = { value: query };
  const output = { innerHTML: '' };
  const root = {
    querySelector(selector) {
      if (selector === '#rimConversationSearchInput') return input;
      if (selector === '#rimConversationSearchResults') return output;
      return null;
    },
    remove() {}
  };
  const controller = new MessageSearchController({
    repository,
    e2eMessageStore,
    getConversation: () => conversation,
    timeline: {},
    documentRef: {},
    windowRef: {}
  });
  controller.root = root;
  return { controller, output };
}

test('secret chat search reads only the current device E2E store', async () => {
  let localArgs = null;
  let serverCalled = false;
  const { controller, output } = createHarness({
    query: 'secret phrase',
    conversation: { id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' },
    e2eMessageStore: {
      async searchConversation(...args) {
        localArgs = args;
        return [{ id: 'message-1', body: 'secret phrase found locally', created_at: '2026-12-09T00:00:00.000Z' }];
      }
    },
    repository: {
      async searchInConversation() {
        serverCalled = true;
        throw new Error('Secret chat search must never query Supabase plaintext.');
      }
    }
  });
  await controller.run();
  assert.deepEqual(localArgs, ['secret-1', 'secret phrase', { limit: 30 }]);
  assert.equal(serverCalled, false);
  assert.match(output.innerHTML, /secret phrase found locally/);
  controller.dispose();
});

test('ordinary chat search stays scoped to the active conversation repository query', async () => {
  let repositoryArgs = null;
  let localCalled = false;
  const { controller, output } = createHarness({
    query: 'ordinary phrase',
    conversation: { id: 'ordinary-1', type: 'direct', is_secret: false, e2e_mode: 'off' },
    e2eMessageStore: {
      async searchConversation() {
        localCalled = true;
        throw new Error('Ordinary chat search must use the conversation repository.');
      }
    },
    repository: {
      async searchInConversation(...args) {
        repositoryArgs = args;
        return { ok: true, value: [{ id: 'message-2', body: 'ordinary phrase found', created_at: '2026-12-09T00:00:00.000Z' }] };
      }
    }
  });
  await controller.run();
  assert.deepEqual(repositoryArgs, ['ordinary-1', 'ordinary phrase', { limit: 30 }]);
  assert.equal(localCalled, false);
  assert.match(output.innerHTML, /ordinary phrase found/);
  controller.dispose();
});

test('secret chat search fails closed when local history is unavailable', async () => {
  let serverCalled = false;
  const { controller, output } = createHarness({
    query: 'secret phrase',
    conversation: { id: 'secret-2', type: 'direct', is_secret: true, e2e_mode: 'required' },
    e2eMessageStore: null,
    repository: {
      async searchInConversation() {
        serverCalled = true;
        return { ok: true, value: [{ id: 'message-3', body: 'must not be returned' }] };
      }
    }
  });
  await controller.run();
  assert.equal(serverCalled, false);
  assert.match(output.innerHTML, /Локальный поиск E2E-истории недоступен/);
  controller.dispose();
});


test('openHit catches repository failures instead of leaking an unhandled rejection', async () => {
  const notices = [];
  const input = { value: 'phrase' };
  const root = { querySelector: () => input, remove() {} };
  const controller = new MessageSearchController({
    repository: { async searchInConversation() { throw new Error('search offline'); } },
    getConversation: () => ({ id: 'c1', is_secret: false, e2e_mode: 'off' }),
    timeline: {},
    documentRef: {},
    windowRef: { toast: message => notices.push(message) }
  });
  controller.root = root;
  await assert.doesNotReject(controller.openHit('m1'));
  assert.deepEqual(notices, ['search offline']);
  controller.dispose();
});

test('openHit ignores results when the active conversation changes during search', async () => {
  let active = { id: 'c1', is_secret: false, e2e_mode: 'off' };
  let loaded = 0;
  const controller = new MessageSearchController({
    repository: { async searchInConversation() { active = { id: 'c2', is_secret: false, e2e_mode: 'off' }; return { ok: true, value: [{ id: 'm1', body: 'phrase' }] }; } },
    getConversation: () => active,
    timeline: { async loadAround() { loaded += 1; } },
    documentRef: {},
    windowRef: { toast() {} }
  });
  controller.root = { querySelector: () => ({ value: 'phrase' }), remove() {} };
  await controller.openHit('m1');
  assert.equal(loaded, 0);
  controller.dispose();
});

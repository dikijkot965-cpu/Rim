import test from 'node:test';
import assert from 'node:assert/strict';
import { bindSocialSurface } from '../src/composition/social-surface.js';

function createHarness(windowRef = {}) {
  const cleanups = [];
  const listeners = [];
  const modalRoot = {
    addEventListener(name, handler) { listeners.push(['add', name, handler]); },
    removeEventListener(name, handler) { listeners.push(['remove', name, handler]); }
  };
  const documentRef = { getElementById: id => id === 'modalRoot' ? modalRoot : null };
  const surface = bindSocialSurface({
    client: {},
    getUser: () => ({ id: 'user-1' }),
    getMessages: () => [],
    getConversations: () => [],
    getActiveConversation: () => null,
    documentRef,
    windowRef,
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    logger: { info() {}, warn() {}, error() {} }
  });
  return { surface, cleanups, listeners, windowRef };
}

const globalKeys = [
  'showUserProfile',
  'findUserByName',
  'rimOpenAddUserToGroup',
  'startChatWith',
  'startSecretChatWith',
  'newSecretDirectChat',
  '__RIM_REPORTS_OWNED',
  'openReportForm',
  'submitReport',
  'rimSubmitReport',
  '__RIM_FORWARD_OWNED',
  'rimForwardChoose',
  'rimForwardMessage',
  'rimDoForward',
  'rimForward'
];

test('social surface restores all previous globals and detaches modal listeners', () => {
  const previous = Object.fromEntries(globalKeys.map((key, index) => [
    key,
    key.endsWith('_OWNED') ? false : () => `prior-${index}`
  ]));
  const harness = createHarness({ ...previous });
  assert.equal(harness.cleanups.length, 1);
  for (const key of globalKeys) assert.notEqual(harness.windowRef[key], previous[key], key);

  harness.cleanups[0]();
  for (const key of globalKeys) assert.equal(harness.windowRef[key], previous[key], key);
  assert.deepEqual(
    harness.listeners.map(([action, name]) => [action, name]),
    [['add', 'click'], ['add', 'keydown'], ['remove', 'click'], ['remove', 'keydown']]
  );
});

test('social surface teardown does not overwrite globals installed by a later owner', () => {
  const previous = { startChatWith: () => 'prior' };
  const harness = createHarness({ ...previous });
  const laterOwner = () => 'later';
  harness.windowRef.startChatWith = laterOwner;

  harness.cleanups[0]();

  assert.equal(harness.windowRef.startChatWith, laterOwner);
  assert.equal(harness.windowRef.showUserProfile, undefined);
  assert.equal(harness.windowRef.__RIM_REPORTS_OWNED, undefined);
});

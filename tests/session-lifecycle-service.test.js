import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionLifecycleService } from '../src/application/session-lifecycle-service.js';

function classList() {
  const values = new Set();
  return {
    add(value) { values.add(value); },
    remove(value) { values.delete(value); },
    contains(value) { return values.has(value); }
  };
}

function fixture({ bridge, logger } = {}) {
  const signOutCalls = [];
  const elements = {
    app: { classList: classList() },
    authScreen: { classList: classList() },
    authStatus: { textContent: '' }
  };
  let legacyUser = { id: 'signed-in-user' };
  const windowRef = {
    currentUser: legacyUser,
    currentProfile: { id: 'signed-in-user' },
    conversations: [{ id: 'conversation-1' }],
    activeConversation: { id: 'conversation-1' },
    messagesCache: [{ id: 'message-1' }],
    replyTarget: { id: 'message-1' },
    __RIM_SET_CURRENT_USER(user) {
      if (bridge) return bridge(user);
      legacyUser = user;
    }
  };
  const service = new SessionLifecycleService({
    client: { auth: { async signOut(options) { signOutCalls.push(options); return { error: null }; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef,
    logger
  });
  return { service, elements, windowRef, signOutCalls, getLegacyUser: () => legacyUser };
}


test('ordinary sign-out revokes only the current device session', async () => {
  const f = fixture();
  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
});

test('signOut clears both the public and lexical legacy user state', async () => {
  const f = fixture();
  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.currentUser, null);
  assert.equal(f.getLegacyUser(), null);
  assert.equal(f.windowRef.currentProfile, null);
  assert.deepEqual(f.windowRef.conversations, []);
  assert.equal(f.windowRef.activeConversation, null);
  assert.deepEqual(f.windowRef.messagesCache, []);
  assert.equal(f.windowRef.replyTarget, null);
  assert.equal(f.elements.app.classList.contains('hidden'), true);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), false);
});

test('a failing legacy bridge or logger cannot interrupt local sign-out cleanup', async () => {
  const warnings = [];
  const f = fixture({
    bridge: () => { throw new Error('legacy bridge unavailable'); },
    logger: { warn(event) { warnings.push(event); throw new Error('logger unavailable'); } }
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.currentUser, null);
  assert.equal(f.windowRef.currentProfile, null);
  assert.deepEqual(f.windowRef.conversations, []);
  assert.deepEqual(warnings, ['session.current_user_bridge_clear.failed']);
});

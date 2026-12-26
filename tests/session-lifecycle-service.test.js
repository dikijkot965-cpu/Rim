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

function fixture({ bridge, logger, signOutResult = { error: null }, sessionResult = { data: { session: null } }, notify = () => {}, onBeforeSignOut, onAfterSignOut } = {}) {
  const signOutCalls = [];
  const appClasses = classList();
  const authClasses = classList();
  // Model the signed-in screen before sign-out: app visible, auth screen hidden.
  authClasses.add('hidden');
  const elements = {
    app: { classList: appClasses },
    authScreen: { classList: authClasses },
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
    client: { auth: { async signOut(options) { signOutCalls.push(options); return signOutResult; }, async getSession() { return sessionResult; } } },
    documentRef: { getElementById(id) { return elements[id] || null; } },
    windowRef,
    logger,
    notify,
    onBeforeSignOut,
    onAfterSignOut
  });
  return { service, elements, windowRef, signOutCalls, getLegacyUser: () => legacyUser };
}




test('diagnostic and notification failures cannot mask an authentication failure', async () => {
  const f = fixture({
    signOutResult: { error: new Error('server revoke failed') },
    sessionResult: { data: { session: { access_token: 'still-active' } } },
    logger: { warn() { throw new Error('logger unavailable'); } },
    notify() { throw new Error('notification unavailable'); }
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
  assert.equal(f.elements.app.classList.contains('hidden'), false);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), true);
});

test('a never-settling pre-sign-out hook cannot block the auth logout request', async () => {
  const f = fixture({ onBeforeSignOut: () => new Promise(() => {}) });
  f.service.lifecycleHookTimeoutMs = 5;

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
  assert.equal(f.windowRef.currentUser, null);
});

test('a never-settling post-sign-out hook cannot hold the logout lock', async () => {
  const f = fixture({ onAfterSignOut: () => new Promise(() => {}) });
  f.service.lifecycleHookTimeoutMs = 5;

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.service.inFlight, false);
  assert.equal(f.windowRef.currentUser, null);
});

test('a failing pre-sign-out hook cannot prevent the local logout request', async () => {
  const f = fixture({
    onBeforeSignOut: async () => { throw new Error('cleanup hook failed'); },
    logger: { warn() { throw new Error('logger unavailable'); } }
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
  assert.equal(f.windowRef.currentUser, null);
});

test('local sign-out clears the UI when server revocation fails after local storage is cleared', async () => {
  const notifications = [];
  const f = fixture({
    signOutResult: { error: new Error('network unavailable') },
    sessionResult: { data: { session: null } },
    notify: message => notifications.push(message)
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
  assert.equal(f.windowRef.currentUser, null);
  assert.equal(f.windowRef.currentProfile, null);
  assert.deepEqual(f.windowRef.conversations, []);
  assert.equal(f.elements.app.classList.contains('hidden'), true);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), false);
  assert.match(f.elements.authStatus.textContent, /серверный отзыв сессии не подтверждён/i);
  assert.match(notifications[0], /локальный выход выполнен/i);
});

test('sign-out failure preserves UI state when the local session is still active', async () => {
  const f = fixture({
    signOutResult: { error: new Error('storage failure') },
    sessionResult: { data: { session: { access_token: 'still-active' } } }
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
  assert.equal(f.windowRef.currentProfile.id, 'signed-in-user');
  assert.equal(f.elements.app.classList.contains('hidden'), false);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), true);
});


test('sign-out fails closed when getSession returns a malformed or incomplete response', async () => {
  for (const response of [undefined, {}, { data: {} }, { data: { session: undefined } }]) {
    const f = fixture({
      signOutResult: { error: new Error('remote revoke failed') },
      sessionResult: response
    });
    if (response === undefined) f.service.client.auth.getSession = async () => undefined;
    const result = await f.service.signOut();

    assert.equal(result.ok, false);
    assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
    assert.equal(f.windowRef.currentProfile.id, 'signed-in-user');
    assert.equal(f.elements.app.classList.contains('hidden'), false);
    assert.equal(f.elements.authScreen.classList.contains('hidden'), true);
  }
});

test('sign-out fails closed when getSession reports an error alongside a null session', async () => {
  const f = fixture({
    signOutResult: { error: new Error('remote revoke failed') },
    sessionResult: {
      error: new Error('local session read failed'),
      data: { session: null }
    }
  });
  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
  assert.equal(f.windowRef.currentProfile.id, 'signed-in-user');
  assert.equal(f.elements.app.classList.contains('hidden'), false);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), true);
});

test('sign-out fails closed when local session state cannot be verified', async () => {
  const f = fixture({
    signOutResult: { error: new Error('remote revoke failed') },
    sessionResult: { error: new Error('session storage unavailable'), data: { session: null } }
  });
  f.service.client.auth.getSession = async () => { throw new Error('storage read failed'); };
  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
  assert.equal(f.windowRef.currentProfile.id, 'signed-in-user');
  assert.equal(f.elements.app.classList.contains('hidden'), false);
  assert.equal(f.elements.authScreen.classList.contains('hidden'), true);
});


test('a failed realtime channel removal does not skip reaction channel cleanup', async () => {
  const warnings = [];
  const f = fixture({ logger: { warn(event, detail) { warnings.push({ event, detail }); } } });
  const realtimeChannel = { topic: 'messages' };
  const reactionChannel = { topic: 'reactions' };
  f.windowRef.realtimeChannel = realtimeChannel;
  f.windowRef.reactionChannel = reactionChannel;
  const removed = [];
  f.service.client.removeChannel = async channel => {
    removed.push(channel);
    if (channel === realtimeChannel) throw new Error('unsubscribe failed');
    return 'ok';
  };

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.deepEqual(removed, [realtimeChannel, reactionChannel]);
  assert.equal(f.windowRef.realtimeChannel, realtimeChannel, 'failed channel remains available for diagnosis');
  assert.equal(f.windowRef.reactionChannel, null, 'successfully removed channel reference is cleared');
  assert.ok(warnings.some(item => item.event === 'session.channel_cleanup.failed' && item.detail.channel === 'realtimeChannel'));
});

test('a timed-out realtime channel remains referenced while logout continues', async () => {
  const warnings = [];
  const f = fixture({ logger: { warn(event, detail) { warnings.push({ event, detail }); } } });
  const channel = { topic: 'messages' };
  f.windowRef.realtimeChannel = channel;
  f.service.client.removeChannel = async () => 'timed out';

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.realtimeChannel, channel);
  assert.ok(warnings.some(item => item.event === 'session.channel_cleanup.incomplete' && item.detail.status === 'timed out'));
});

test('a never-settling realtime unsubscribe cannot block local logout', async () => {
  const warnings = [];
  const f = fixture({ logger: { warn(event, detail) { warnings.push({ event, detail }); } } });
  const channel = { topic: 'messages' };
  f.windowRef.realtimeChannel = channel;
  f.service.channelCleanupTimeoutMs = 5;
  f.service.client.removeChannel = () => new Promise(() => {});

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.realtimeChannel, channel, 'timed-out channel remains available for later cleanup');
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }], 'auth logout proceeds after channel timeout');
  assert.ok(warnings.some(item => item.event === 'session.channel_cleanup.incomplete' && item.detail.status === 'timeout'));
});

test('missing realtime removal API does not falsely clear live channel references', async () => {
  const warnings = [];
  const f = fixture({ logger: { warn(event, detail) { warnings.push({ event, detail }); } } });
  const channel = { topic: 'messages' };
  f.windowRef.realtimeChannel = channel;

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.realtimeChannel, channel);
  assert.ok(warnings.some(item => item.event === 'session.channel_cleanup.unavailable'));
});


test('concurrent sign-out requests do not issue duplicate auth revocations', async () => {
  const f = fixture();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  f.service.client.auth.signOut = async options => {
    f.signOutCalls.push(options);
    await gate;
    return { error: null };
  };

  const first = f.service.signOut();
  for (let attempt = 0; attempt < 10 && f.signOutCalls.length === 0; attempt += 1) {
    await Promise.resolve();
  }
  assert.equal(f.signOutCalls.length, 1, 'first request should have reached Supabase');
  const second = await f.service.signOut();
  assert.equal(second.ok, false, 'concurrent request should be rejected');
  assert.equal(f.signOutCalls.length, 1, 'only one Supabase revoke should be sent');

  release();
  const firstResult = await first;
  assert.equal(firstResult.ok, true);
  assert.equal(f.service.inFlight, false);
});

test('a failed sign-out releases the lock and allows a later retry', async () => {
  const f = fixture({
    signOutResult: { error: new Error('temporary revoke failure') },
    sessionResult: { data: { session: { access_token: 'still-active' } } }
  });
  const first = await f.service.signOut();
  assert.equal(first.ok, false);
  assert.equal(f.service.inFlight, false);

  f.service.client.auth.signOut = async options => {
    f.signOutCalls.push(options);
    return { error: null };
  };
  const second = await f.service.signOut();

  assert.equal(second.ok, true);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }, { scope: 'local' }]);
  assert.equal(f.service.inFlight, false);
});

test('a failing auth status element cannot turn a completed logout into an error', async () => {
  const f = fixture();
  Object.defineProperty(f.elements.authStatus, 'textContent', {
    set() { throw new Error('DOM status element is detached'); }
  });

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.equal(f.windowRef.currentUser, null);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
});

test('sign-out completes when no DOM document is available', async () => {
  const f = fixture();
  f.service.document = null;

  const result = await f.service.signOut();

  assert.equal(result.ok, true);
  assert.deepEqual(f.signOutCalls, [{ scope: 'local' }]);
  assert.equal(f.windowRef.currentUser, null);
  assert.equal(f.windowRef.currentProfile, null);
});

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


test('plain-object auth errors retain their message in diagnostics and notification', async () => {
  const warnings = [];
  const notifications = [];
  const f = fixture({
    signOutResult: { error: { message: 'storage adapter failed' } },
    sessionResult: { data: { session: { access_token: 'still-active' } } },
    logger: { warn(event, detail) { warnings.push({ event, detail }); } },
    notify: message => notifications.push(message)
  });

  const result = await f.service.signOut();

  assert.equal(result.ok, false);
  assert.ok(warnings.some(item => item.event === 'session.signOut.failed' && item.detail.message === 'storage adapter failed'));
  assert.match(notifications[0], /storage adapter failed/);
  assert.equal(f.windowRef.currentUser.id, 'signed-in-user');
});

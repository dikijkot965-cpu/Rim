import test from 'node:test';
import assert from 'node:assert/strict';
import { bindConversationOpenSurface } from '../src/composition/conversation-open-surface.js';

test('backToChats closes the chat shell and returns through canonical section navigation', () => {
  const calls = [];
  const classList = label => ({
    add(...names) { calls.push(label + ':add:' + names.join(',')); },
    remove(...names) { calls.push(label + ':remove:' + names.join(',')); },
    toggle() {}
  });
  const documentRef = {
    getElementById(id) {
      if (id === 'app') return { classList: classList('app') };
      if (id === 'chatWindow') return { classList: classList('chat') };
      if (id === 'sidebar') return { classList: classList('sidebar') };
      return null;
    }
  };
  const windowRef = {
    backToChats: () => calls.push('legacy-back'),
    showSection: section => calls.push('section:' + section),
    rimResetConversationTimeline: () => calls.push('timeline:reset')
  };
  const conversationShell = { closeMobileShell: () => calls.push('shell:close') };
  const typingPresence = { unbind: () => calls.push('typing:unbind') };
  const readReceipts = { unbind: () => calls.push('receipts:unbind') };
  let activeConversation = { id: 'dm-1' };
  let replyTarget = { id: 'reply-1' };
  const lifecycle = { disposed: false, add() {} };

  bindConversationOpenSurface({
    conversationShell,
    getUser: () => ({ id: 'user-1' }),
    getConversations: () => [],
    getActiveConversation: () => activeConversation,
    setActiveConversation: value => { activeConversation = value; calls.push('active:cleared'); },
    setReplyTarget: value => { replyTarget = value; calls.push('reply:cleared'); },
    cancelReply: () => calls.push('reply:cancel'),
    typingPresence,
    readReceipts,
    client: null,
    lifecycle,
    entrypoints: { wrap() {} },
    documentRef,
    windowRef
  });

  assert.equal(windowRef.backToChats(), true);
  assert.ok(!calls.includes('legacy-back'));
  assert.ok(calls.includes('timeline:reset'));
  assert.ok(calls.includes('reply:cancel'));
  assert.ok(calls.includes('reply:cleared'));
  assert.ok(calls.includes('active:cleared'));
  assert.ok(calls.includes('typing:unbind'));
  assert.ok(calls.includes('receipts:unbind'));
  assert.equal(activeConversation, null);
  assert.equal(replyTarget, null);
  assert.ok(calls.includes('shell:close'));
  assert.ok(calls.includes('section:chats'));
  assert.ok(calls.includes('app:remove:rim-chat-focus'));
  assert.ok(calls.includes('chat:remove:open,mobile-active'));
  assert.ok(calls.includes('sidebar:remove:mobile-hidden'));
});


test('sign-out invalidates navigation and releases typing/read-receipt subscriptions', async () => {
  let authHandler = null;
  const calls = [];
  const client = {
    auth: {
      onAuthStateChange(handler) {
        authHandler = handler;
        return { data: { subscription: { unsubscribe() { calls.push('auth:unsubscribe'); } } } };
      }
    }
  };
  const lifecycle = { disposed: false, add() {} };
  const windowRef = { showSection() {} };
  const documentRef = { getElementById() { return null; } };
  const typingPresence = { async unbind() { calls.push('typing:unbind'); } };
  const readReceipts = { async unbind() { calls.push('receipts:unbind'); } };
  bindConversationOpenSurface({
    client, lifecycle, typingPresence, readReceipts,
    getUser: () => ({ id: 'u1' }), getConversations: () => [],
    getActiveConversation: () => null, setActiveConversation() {},
    entrypoints: { wrap() {} }, documentRef, windowRef
  });
  assert.equal(typeof authHandler, 'function');
  authHandler('SIGNED_OUT', null);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(calls.includes('typing:unbind'));
  assert.ok(calls.includes('receipts:unbind'));
});


test('conversation navigation teardown restores previous global routes and ownership marker', () => {
  const previousBack = () => 'previous-back';
  const previousFocus = () => 'previous-focus';
  const previousBegin = () => 'previous-begin';
  const previousIsCurrent = () => 'previous-current';
  const previousCommit = () => 'previous-commit';
  const windowRef = {
    backToChats: previousBack,
    __RIM_BACK_TO_CHATS_OWNED: false,
    __rimMarkChatFocus: previousFocus,
    rimBeginConversationNavigation: previousBegin,
    rimIsConversationNavigationCurrent: previousIsCurrent,
    rimCommitConversationSelection: previousCommit,
    showSection() {}
  };
  const disposers = [];
  bindConversationOpenSurface({
    client: null,
    lifecycle: { disposed: false, add(dispose) { disposers.push(dispose); } },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [],
    getActiveConversation: () => null,
    setActiveConversation() {},
    entrypoints: { wrap() {} },
    documentRef: { getElementById() { return null; } },
    windowRef
  });
  assert.notEqual(windowRef.backToChats, previousBack);
  assert.notEqual(windowRef.__rimMarkChatFocus, previousFocus);
  assert.notEqual(windowRef.rimBeginConversationNavigation, previousBegin);
  assert.notEqual(windowRef.rimIsConversationNavigationCurrent, previousIsCurrent);
  assert.notEqual(windowRef.rimCommitConversationSelection, previousCommit);
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(windowRef.backToChats, previousBack);
  assert.equal(windowRef.__RIM_BACK_TO_CHATS_OWNED, false);
  assert.equal(windowRef.__rimMarkChatFocus, previousFocus);
  assert.equal(windowRef.rimBeginConversationNavigation, previousBegin);
  assert.equal(windowRef.rimIsConversationNavigationCurrent, previousIsCurrent);
  assert.equal(windowRef.rimCommitConversationSelection, previousCommit);
});

test('conversation navigation teardown does not overwrite a newer route owner', () => {
  const disposers = [];
  const windowRef = { showSection() {} };
  bindConversationOpenSurface({
    client: null,
    lifecycle: { disposed: false, add(dispose) { disposers.push(dispose); } },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [],
    getActiveConversation: () => null,
    setActiveConversation() {},
    entrypoints: { wrap() {} },
    documentRef: { getElementById() { return null; } },
    windowRef
  });
  const newerBack = () => 'newer-back';
  const newerFocus = () => 'newer-focus';
  const newerNavigation = () => 'newer-navigation';
  windowRef.backToChats = newerBack;
  windowRef.__rimMarkChatFocus = newerFocus;
  windowRef.rimBeginConversationNavigation = newerNavigation;
  windowRef.__RIM_BACK_TO_CHATS_OWNED = true;
  for (const dispose of disposers.reverse()) dispose();
  assert.equal(windowRef.backToChats, newerBack);
  assert.equal(windowRef.__RIM_BACK_TO_CHATS_OWNED, true);
  assert.equal(windowRef.__rimMarkChatFocus, newerFocus);
  assert.equal(windowRef.rimBeginConversationNavigation, newerNavigation);
});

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

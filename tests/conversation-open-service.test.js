import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationOpenService } from '../src/application/conversation-open-service.js';

test('modular open resolves, commits, loads and subscribes', async () => {
  const calls = [];
  const chat = { id: 'c1', type: 'direct', title: 'Пилот' };
  const token = { sequence: 1, conversationId: 'c1' };
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [chat],
    beginNavigation: id => { calls.push(`begin:${id}`); return token; },
    isNavigationCurrent: () => true,
    commitSelection: (t, c) => { calls.push(`commit:${c.id}`); return true; },
    shell: {
      applyAfterSelection: (c, options) => calls.push(`shell:${c.id}:${String(options.renderList)}`)
    },
    loadMessages: async () => { calls.push('load'); },
    renderConversationList: () => calls.push('renderList'),
    subscribeMessages: () => calls.push('sub'),
    markRead: async () => calls.push('read'),
    cancelReply: () => calls.push('cancelReply'),
    documentRef: {
      getElementById: id => (id === 'chatWindow' ? { classList: { add() {} } } : null)
    },
    notify: () => {}
  });
  const result = await service.open('c1');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['begin:c1', 'cancelReply', 'commit:c1', 'shell:c1:false', 'renderList', 'load', 'sub', 'read']);
});

test('modular open fails closed without user or host', async () => {
  const notes = [];
  const service = new ConversationOpenService({
    getUser: () => null,
    documentRef: { getElementById: () => null },
    notify: m => notes.push(m)
  });
  const result = await service.open('c1');
  assert.equal(result.ok, false);
  assert.ok(notes[0]);
});

test('modular open resolves missing chat via repository', async () => {
  const calls = [];
  const chat = { id: 'c9', type: 'group', title: 'Штаб' };
  const token = { sequence: 2, conversationId: 'c9' };
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [],
    setConversations: list => calls.push(`set:${list[0].id}`),
    resolveConversation: async (id) => { calls.push(`resolve:${id}`); return chat; },
    beginNavigation: () => token,
    isNavigationCurrent: () => true,
    commitSelection: () => true,
    shell: {
      paintProvisionalHeader: () => {},
      openMobileShell: () => {},
      applyAfterSelection: () => {}
    },
    loadMessages: async () => {},
    subscribeMessages: () => {},
    documentRef: { getElementById: () => ({ classList: { add() {} } }) },
    notify: () => {}
  });
  const result = await service.open('c9');
  assert.equal(result.ok, true);
  assert.ok(calls.includes('resolve:c9'));
  assert.ok(calls.includes('set:c9'));
});


test('modular open stops stale post-load effects after the signed-in account changes', async () => {
  let user = { id: 'user-a' };
  let resolveMessages;
  const calls = [];
  const service = new ConversationOpenService({
    getUser: () => user,
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    beginNavigation: () => ({ sequence: 1, conversationId: 'c1' }),
    isNavigationCurrent: () => true,
    commitSelection: () => true,
    shell: { paintProvisionalHeader() {}, openMobileShell() {}, applyAfterSelection() { calls.push('after'); } },
    loadMessages: () => new Promise(resolve => { resolveMessages = resolve; }),
    subscribeMessages: () => calls.push('subscribe'),
    markRead: () => calls.push('read'),
    documentRef: { getElementById: () => ({}) },
    notify: () => {}
  });
  const pending = service.open('c1');
  await Promise.resolve();
  user = { id: 'user-b' };
  resolveMessages();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.value.stale, true);
  assert.deepEqual(calls, ['after']);
});

test('reopening the same direct conversation reloads its timeline and forces a fresh realtime subscription', async () => {
  const calls = [];
  const chat = { id: 'same-dm', type: 'direct' };
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [chat],
    beginNavigation: id => ({ conversationId: id, sequence: calls.length + 1 }),
    isNavigationCurrent: () => true,
    commitSelection: () => true,
    shell: { paintProvisionalHeader() {}, openMobileShell() {}, applyAfterSelection() {} },
    loadMessages: async target => calls.push('load:' + target.id),
    subscribeMessages: async options => calls.push('subscribe:' + String(options?.force)),
    documentRef: { getElementById: () => ({ classList: { add() {} } }) },
    notify: () => {}
  });
  await service.open('same-dm');
  await service.open('same-dm');
  assert.deepEqual(calls, ['load:same-dm', 'subscribe:true', 'load:same-dm', 'subscribe:true']);
});


test('complete shell is applied once before slow message history resolves', async () => {
  const calls = [];
  let releaseMessages;
  const chat = { id: 'slow-dm', type: 'direct' };
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [chat],
    beginNavigation: id => ({ conversationId: id, sequence: 1 }),
    isNavigationCurrent: () => true,
    commitSelection: () => true,
    shell: {
      applyAfterSelection: (conversation, options) => {
        calls.push('shell:' + conversation.id + ':renderList=' + options.renderList);
      }
    },
    renderConversationList: () => calls.push('render-list'),
    loadMessages: () => {
      calls.push('history-start');
      return new Promise(resolve => { releaseMessages = resolve; });
    },
    subscribeMessages: async () => calls.push('subscribe'),
    markRead: async () => calls.push('mark-read'),
    documentRef: { getElementById: () => ({}) },
    notify: () => {}
  });
  const pending = service.open('slow-dm');
  await Promise.resolve();
  assert.deepEqual(calls, ['shell:slow-dm:renderList=false', 'render-list', 'history-start']);
  releaseMessages();
  const result = await pending;
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    'shell:slow-dm:renderList=false', 'render-list', 'history-start', 'subscribe', 'mark-read'
  ]);
});


test('stale navigation during realtime subscribe cannot mark a different conversation read', async () => {
  let current = true;
  let releaseSubscribe;
  const calls = [];
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    beginNavigation: () => ({ id: 'token' }),
    isNavigationCurrent: () => current,
    commitSelection: () => true,
    shell: { applyAfterSelection() {} },
    loadMessages: async () => {},
    subscribeMessages: () => new Promise(resolve => { releaseSubscribe = resolve; }),
    markRead: () => calls.push('mark-read'),
    trackOpen: () => calls.push('track'),
    documentRef: { getElementById: () => ({}) },
    notify() {}
  });
  const pending = service.open('c1');
  await Promise.resolve();
  current = false;
  releaseSubscribe();
  const result = await pending;
  assert.equal(result.value.stale, true);
  assert.deepEqual(calls, []);
});

test('stale navigation during mark-read prevents subsequent analytics side effects', async () => {
  let current = true;
  let releaseMarkRead;
  const calls = [];
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    beginNavigation: () => ({ id: 'token' }),
    isNavigationCurrent: () => current,
    commitSelection: () => true,
    shell: { applyAfterSelection() {} },
    loadMessages: async () => {},
    subscribeMessages: async () => {},
    markRead: () => new Promise(resolve => { releaseMarkRead = resolve; }),
    trackOpen: () => calls.push('track'),
    documentRef: { getElementById: () => ({}) },
    notify() {}
  });
  const pending = service.open('c1');
  await Promise.resolve();
  await Promise.resolve();
  current = false;
  releaseMarkRead();
  const result = await pending;
  assert.equal(result.value.stale, true);
  assert.deepEqual(calls, []);
});

test('resolver cannot substitute a different conversation ID', async () => {
  const calls = [];
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [],
    resolveConversation: async () => ({ id: 'other-chat', type: 'direct' }),
    beginNavigation: () => ({ id: 'token' }),
    isNavigationCurrent: () => true,
    commitSelection: () => true,
    shell: { applyAfterSelection() { calls.push('shell'); } },
    loadMessages: async () => calls.push('load'),
    documentRef: { getElementById: () => ({}) },
    notify() {}
  });
  const result = await service.open('requested-chat');
  assert.equal(result.ok, false);
  assert.deepEqual(calls, []);
});

test('missing history loader fails instead of reporting an empty successful open', async () => {
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    documentRef: { getElementById: () => ({}) },
    notify() {}
  });
  const result = await service.open('c1');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /истории сообщений не подключён/);
});

test('navigation adapter exceptions return a typed error result instead of rejecting open()', async () => {
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    beginNavigation() { throw new Error('navigation adapter failed'); },
    documentRef: { getElementById: () => ({}) },
    notify() {}
  });
  await assert.doesNotReject(async () => {
    const result = await service.open('c1');
    assert.equal(result.ok, false);
    assert.match(result.error.message, /navigation adapter failed/);
  });
});

test('asynchronous shell decoration failures are logged without stranding the conversation open', async () => {
  const warnings = [];
  const calls = [];
  const service = new ConversationOpenService({
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'c1', type: 'direct' }],
    shell: { applyAfterSelection: async () => { throw new Error('decoration failed'); } },
    loadMessages: async () => calls.push('load'),
    subscribeMessages: async () => calls.push('subscribe'),
    documentRef: { getElementById: () => ({}) },
    logger: { warn(event) { warnings.push(event); } },
    notify() {}
  });
  const result = await service.open('c1');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['load', 'subscribe']);
  assert.ok(warnings.includes('chat.open.shell_setup.failed'));
});

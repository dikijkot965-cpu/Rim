import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOutboxItem,
  markOutboxSending,
  markOutboxSent,
  markOutboxFailed,
  listRetryable,
  isNetworkLikeError
} from '../src/domain/outbox.js';
import { MessageOutboxService } from '../src/application/message-outbox-service.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('outbox item lifecycle', () => {
  const created = createOutboxItem({ userId: 'user-1', conversationId: 'c1', body: 'Слава' });
  assert.equal(created.ok, true);
  const sending = markOutboxSending(created.value);
  assert.equal(sending.value.status, 'sending');
  assert.equal(sending.value.attempts, 1);
  const sent = markOutboxSent(sending.value);
  assert.equal(sent.value.status, 'sent');
  const failed = markOutboxFailed(sending.value, 'offline');
  assert.equal(failed.value.status, 'failed');
  assert.equal(listRetryable([created.value, failed.value]).length, 1);
  assert.equal(listRetryable([created.value, failed.value], Date.now() + 60000).length, 2);
});

test('outbox preserves the caller-provided delivery ID across offline retries', async () => {
  const created = createOutboxItem({ userId: 'user-a', conversationId: 'c1', body: 'queued', clientMessageId: 'stable-offline-op' });
  assert.equal(created.ok, true);
  assert.equal(created.value.id, 'stable-offline-op');
});

test('network error detection', () => {
  assert.equal(isNetworkLikeError(new Error('Failed to fetch')), true);
  assert.equal(isNetworkLikeError(new Error('validation failed')), false);
});

test('MessageOutboxService persists and flushes', async () => {
  const mem = {
    data: {},
    getItem(k) { return this.data[k] ?? null; },
    setItem(k, v) { this.data[k] = String(v); }
  };
  let calls = 0;
  const service = new MessageOutboxService({
    storage: mem,
    sendText: async (body) => {
      calls += 1;
      assert.equal(body, 'Привет');
      return { ok: true, value: { id: 'm1' } };
    },
    getUserId: () => 'user-1',
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} }
  });
  const queued = service.enqueueText({ userId: 'user-1', conversationId: 'c1', body: 'Привет' });
  assert.equal(queued.ok, true);
  assert.equal(service.list().length, 1);
  const flushed = await service.flush();
  assert.equal(flushed.ok, true);
  assert.equal(calls, 1);
  assert.equal(service.list().length, 0);
});

test('surface owns outbox flag', () => {
  const src = readFileSync(join(root, 'src/composition/message-commands-surface.js'), 'utf8');
  assert.match(src, /MessageOutboxService/);
  assert.match(src, /__RIM_MESSAGE_OUTBOX_OWNED/);
  assert.match(src, /isNetworkLikeError/);
});

test('outbox is isolated by account and refuses unowned messages', () => {
  const mem = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = String(v); } };
  let owner = 'user-a';
  const service = new MessageOutboxService({ storage: mem, getUserId: () => owner, windowRef: { addEventListener() {}, removeEventListener() {}, navigator: { onLine: false } } });
  assert.equal(service.enqueueText({ conversationId: 'c1', body: 'A' }).ok, true);
  assert.equal(service.list().length, 1);
  owner = 'user-b';
  assert.equal(service.list().length, 0);
  assert.equal(service.enqueueText({ userId: 'user-a', conversationId: 'c1', body: 'wrong owner' }).ok, false);
  owner = 'user-a';
  assert.equal(service.list().length, 1);
});

test('outbox fails closed when local persistence fails', () => {
  const service = new MessageOutboxService({
    storage: { getItem() { return null; }, setItem() { throw new Error('quota'); } },
    getUserId: () => 'user-a',
    windowRef: { addEventListener() {}, removeEventListener() {}, navigator: { onLine: false } }
  });
  const result = service.enqueueText({ conversationId: 'c1', body: 'Не терять' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /сохранить сообщение/);
});


test('outbox preserves conversation type for server-side direct-chat policy checks', async () => {
  const mem = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = String(v); } };
  let received = null;
  const service = new MessageOutboxService({
    storage: mem,
    getUserId: () => 'user-a',
    sendText: async (_body, options) => { received = options; return { ok: true }; },
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} }
  });
  service.enqueueText({ userId: 'user-a', conversationId: 'c1', conversationType: 'direct', body: 'queued' });
  await service.flush();
  assert.equal(received.conversationType, 'direct');
  assert.equal(received.expectedUserId, 'user-a');
});

test('outbox preserves private-group status for safe E2E scope checks on retry', async () => {
  const mem = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = String(v); } };
  let received = null;
  const service = new MessageOutboxService({
    storage: mem,
    getUserId: () => 'user-a',
    sendText: async (_body, options) => { received = options; return { ok: true }; },
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} }
  });
  service.enqueueText({ userId: 'user-a', conversationId: 'g1', conversationType: 'group', conversationIsPrivate: false, body: 'queued' });
  await service.flush();
  assert.equal(received.conversationType, 'group');
  assert.equal(received.conversationIsPrivate, false);
});


test('separate tabs serialize outbox flushes with the same account-scoped Web Lock', async () => {
  const mem = {
    data: {},
    getItem(k) { return this.data[k] ?? null; },
    setItem(k, v) { this.data[k] = String(v); }
  };
  let tail = Promise.resolve();
  const lockCalls = [];
  const locks = {
    request(name, options, callback) {
      lockCalls.push({ name, options });
      const run = tail.then(() => callback({ name }));
      tail = run.then(() => undefined, () => undefined);
      return run;
    }
  };
  let sends = 0;
  const makeWindow = () => ({
    navigator: { onLine: true, locks },
    addEventListener() {},
    removeEventListener() {}
  });
  const first = new MessageOutboxService({
    storage: mem,
    getUserId: () => 'user-a',
    windowRef: makeWindow(),
    sendText: async () => {
      sends += 1;
      await new Promise(resolve => setTimeout(resolve, 5));
      return { ok: true, value: { id: 'server-message' } };
    }
  });
  const second = new MessageOutboxService({
    storage: mem,
    getUserId: () => 'user-a',
    windowRef: makeWindow(),
    sendText: async () => {
      sends += 1;
      return { ok: true, value: { id: 'duplicate-server-message' } };
    }
  });

  assert.equal(first.enqueueText({ conversationId: 'c1', body: 'once' }).ok, true);
  const results = await Promise.all([first.flush(), second.flush()]);

  assert.ok(results.every(result => result.ok));
  assert.equal(sends, 1, 'the second tab must re-read the queue after the first tab drains it');
  assert.equal(first.list().length, 0);
  assert.equal(lockCalls.length, 2);
  assert.ok(lockCalls.every(call => call.name === 'rim-message-outbox:user-a'));
  assert.ok(lockCalls.every(call => call.options.mode === 'exclusive'));
});

test('outbox retains per-tab fallback when Web Locks API is unavailable', async () => {
  const mem = { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = String(v); } };
  let sends = 0;
  const service = new MessageOutboxService({
    storage: mem,
    getUserId: () => 'user-a',
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} },
    sendText: async () => { sends += 1; return { ok: true }; }
  });
  service.enqueueText({ conversationId: 'c1', body: 'fallback' });
  const result = await service.flush();
  assert.equal(result.ok, true);
  assert.equal(sends, 1);
});


test('outbox auth listener binding is idempotent and replaces stale auth clients', () => {
  const service = new MessageOutboxService({
    storage: { getItem() { return null; }, setItem() {} },
    getUserId: () => null,
    windowRef: { addEventListener() {}, removeEventListener() {} }
  });
  const first = { calls: 0, unsubscribes: 0, onAuthStateChange() {
    this.calls += 1;
    return { data: { subscription: { unsubscribe: () => { this.unsubscribes += 1; } } } };
  } };
  const second = { calls: 0, unsubscribes: 0, onAuthStateChange() {
    this.calls += 1;
    return { data: { subscription: { unsubscribe: () => { this.unsubscribes += 1; } } } };
  } };

  assert.equal(service.bindAuthListener(first), true);
  assert.equal(service.bindAuthListener(first), false);
  assert.equal(first.calls, 1, 'same auth client must not register duplicate listeners');

  assert.equal(service.bindAuthListener(second), true);
  assert.equal(first.unsubscribes, 1, 'replaced auth subscription must be released');
  assert.equal(second.calls, 1);

  service.dispose();
  service.dispose();
  assert.equal(second.unsubscribes, 1, 'dispose must release the active subscription exactly once');
  assert.equal(service.bindAuthListener(second), true, 'dispose leaves the service reusable');
  assert.equal(second.calls, 2);
  service.dispose();
});

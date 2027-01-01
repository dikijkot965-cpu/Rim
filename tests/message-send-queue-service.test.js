import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageSendQueueService } from '../src/application/message-send-queue-service.js';

test('serializes sends within one conversation and preserves FIFO order', async () => {
  const queue = new MessageSendQueueService();
  const events = [];
  let releaseFirst;
  const gate = new Promise(resolve => { releaseFirst = resolve; });
  const first = queue.enqueue('chat-a', async () => {
    events.push('first:start');
    await gate;
    events.push('first:end');
    return 'first';
  });
  const second = queue.enqueue('chat-a', async () => {
    events.push('second');
    return 'second';
  });
  await Promise.resolve();
  assert.deepEqual(events, ['first:start']);
  assert.equal(queue.pendingCount('chat-a'), 2);
  releaseFirst();
  assert.deepEqual(await Promise.all([first, second]), ['first', 'second']);
  assert.deepEqual(events, ['first:start', 'first:end', 'second']);
  assert.equal(queue.pendingCount('chat-a'), 0);
});

test('allows different conversations to send concurrently', async () => {
  const queue = new MessageSendQueueService();
  const started = [];
  let releaseA;
  let releaseB;
  const gateA = new Promise(resolve => { releaseA = resolve; });
  const gateB = new Promise(resolve => { releaseB = resolve; });
  const a = queue.enqueue('chat-a', async () => { started.push('a'); await gateA; return 'a'; });
  const b = queue.enqueue('chat-b', async () => { started.push('b'); await gateB; return 'b'; });
  await Promise.resolve();
  assert.deepEqual(new Set(started), new Set(['a', 'b']));
  releaseA();
  releaseB();
  assert.deepEqual(await Promise.all([a, b]), ['a', 'b']);
});

test('a failed send does not block the next send in the same conversation', async () => {
  const queue = new MessageSendQueueService();
  const second = [];
  const first = queue.enqueue('chat-a', async () => { throw new Error('network'); });
  const next = queue.enqueue('chat-a', async () => { second.push('sent'); return true; });
  await assert.rejects(first, /network/);
  assert.equal(await next, true);
  assert.deepEqual(second, ['sent']);
});

test('dispose rejects queued work and prevents new sends', async () => {
  const queue = new MessageSendQueueService();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const running = queue.enqueue('chat-a', async () => { await gate; return 'running'; });
  const pending = queue.enqueue('chat-a', async () => 'pending');
  await Promise.resolve();
  queue.dispose();
  await assert.rejects(pending, /disposed before the message started/);
  await assert.rejects(queue.enqueue('chat-a', async () => 'new'), /queue is disposed/);
  release();
  assert.equal(await running, 'running');
});


test('rejects blank conversation IDs and accepts numeric IDs with synchronous operations', async () => {
  const queue = new MessageSendQueueService();
  await assert.rejects(queue.enqueue('   ', () => 'never'), /Conversation ID is required/);
  const result = await queue.enqueue(42, () => 'sent');
  assert.equal(result, 'sent');
  assert.equal(queue.pendingCount('42'), 0);
  queue.dispose();
  queue.dispose();
});

test('a synchronous operation failure does not block the next queued send', async () => {
  const queue = new MessageSendQueueService();
  const failed = queue.enqueue('chat-sync', () => { throw new Error('sync failure'); });
  const next = queue.enqueue('chat-sync', () => 'recovered');
  await assert.rejects(failed, /sync failure/);
  assert.equal(await next, 'recovered');
});

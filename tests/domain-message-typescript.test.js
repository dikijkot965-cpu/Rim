import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createClientMessageId,
  normalizeClientMessageId,
  normalizeMessageBody,
  validateImageAttachment,
  MESSAGE_IMAGE_MAX_BYTES
} from '../src/domain/message.js';
import {
  createOutboxItem,
  markOutboxFailed,
  markOutboxSending,
  listRetryable
} from '../src/domain/outbox.js';

test('typed message domain keeps the stable ID and validation boundary', () => {
  const id = createClientMessageId({ randomUUID: () => '123e4567-e89b-42d3-a456-426614174000' });
  assert.equal(id, '123e4567-e89b-42d3-a456-426614174000');
  assert.equal(normalizeClientMessageId('stable-op-1'), 'stable-op-1');
  assert.throws(() => normalizeClientMessageId('invalid id'));
  assert.deepEqual(normalizeMessageBody('  hello  '), { ok: true, body: 'hello' });
  assert.equal(normalizeMessageBody(' ').ok, false);
  assert.equal(validateImageAttachment({ type: 'image/png', size: MESSAGE_IMAGE_MAX_BYTES }).ok, true);
  assert.equal(validateImageAttachment({ type: 'image/png', size: MESSAGE_IMAGE_MAX_BYTES + 1 }).ok, false);
});

test('typed outbox keeps immutable state and deterministic retry eligibility', () => {
  const created = createOutboxItem({
    userId: 'user-1',
    conversationId: 'conversation-1',
    body: 'queued',
    clientMessageId: 'stable-operation-1'
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(Object.isFrozen(created.value), true);

  const sending = markOutboxSending(created.value);
  assert.equal(sending.ok, true);
  if (!sending.ok) return;
  assert.equal(sending.value.attempts, 1);
  assert.equal(sending.value.status, 'sending');

  const failed = markOutboxFailed(sending.value, new Error('offline'));
  assert.equal(failed.ok, true);
  if (!failed.ok) return;
  assert.equal(failed.value.status, 'failed');
  assert.equal(failed.value.lastError, 'offline');
  assert.equal(listRetryable([failed.value], (failed.value.nextAttemptAt ?? 0) - 1).length, 0);
  assert.equal(listRetryable([failed.value], failed.value.nextAttemptAt).length, 1);
});

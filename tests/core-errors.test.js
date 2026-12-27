import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeError, RimError } from '../src/core/errors.js';

test('RimError preserves retryability, correlation ID and native cause', () => {
  const cause = new Error('network');
  const error = new RimError('NETWORK', 'Offline', { retryable: true, correlationId: 'trace-1', cause });
  assert.equal(error.name, 'RimError');
  assert.equal(error.code, 'NETWORK');
  assert.equal(error.retryable, true);
  assert.equal(error.correlationId, 'trace-1');
  assert.equal(error.cause, cause);
});

test('normalizeError preserves RimError identity and normalizes unknown failures', () => {
  const known = new RimError('AUTH', 'Denied');
  assert.equal(normalizeError(known), known);

  const cause = new Error('connection lost');
  const normalized = normalizeError(cause, 'trace-2');
  assert.equal(normalized.code, 'UNEXPECTED');
  assert.equal(normalized.message, 'connection lost');
  assert.equal(normalized.cause, cause);
  assert.equal(normalized.correlationId, 'trace-2');
});

test('normalizeError safely handles null, strings and malformed error-like objects', () => {
  assert.equal(normalizeError(null).message, 'Неизвестная ошибка');
  assert.equal(normalizeError('offline').message, 'Неизвестная ошибка');
  assert.equal(normalizeError({ code: 409, message: 'Conflict' }).code, 409);
});

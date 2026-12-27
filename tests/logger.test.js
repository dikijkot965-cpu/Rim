import test from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '../src/core/logger.js';

test('logger emits structured context and preserves caller correlation identifiers', () => {
  const calls = [];
  const logger = new Logger({
    app: 'RIM-test',
    version: '4.2',
    sink: {
      info: (...args) => calls.push(['info', ...args]),
      warn: (...args) => calls.push(['warn', ...args]),
      error: (...args) => calls.push(['error', ...args])
    }
  });

  logger.info('auth.started', { correlationId: 'trace-1', userId: 'user-1' });
  logger.warn('auth.retry', { attempt: 2 });
  logger.error('auth.failed', Object.assign(new Error('offline'), { code: 'NETWORK' }), { requestId: 'req-1' });

  assert.equal(calls.length, 3);
  assert.equal(calls[0][1], '[RIM]');
  assert.equal(calls[0][2], 'auth.started');
  assert.deepEqual(calls[0][3], {
    app: 'RIM-test', version: '4.2', correlationId: 'trace-1',
    at: calls[0][3].at, userId: 'user-1'
  });
  assert.equal(Number.isNaN(Date.parse(calls[0][3].at)), false);
  assert.equal(calls[1][3].attempt, 2);
  assert.equal(calls[2][3].error.name, 'Error');
  assert.equal(calls[2][3].error.message, 'offline');
  assert.equal(calls[2][3].error.code, 'NETWORK');
});

test('logger safely accepts non-Error values and optional sink methods', () => {
  const calls = [];
  const logger = new Logger({ sink: { error: (...args) => calls.push(args) } });
  assert.doesNotThrow(() => logger.error('unexpected', 'raw-error'));
  assert.equal(calls[0][2].error.name, undefined);
  assert.equal(calls[0][2].error.message, undefined);
  assert.equal(calls[0][2].error.code, undefined);
});

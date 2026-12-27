import test from 'node:test';
import assert from 'node:assert/strict';
import { HealthRegistry } from '../src/core/health.js';

test('health checks report success and normalize thrown failures', async () => {
  const registry = new HealthRegistry();
  registry.register('database', async () => true);
  registry.register('cache', () => { throw new Error('cache unavailable'); });
  registry.register('transport', () => { throw 'transport unavailable'; });

  const report = await registry.run();
  assert.equal(report.status, 'degraded');
  assert.match(report.at, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(report.checks.map(check => [check.name, check.status, check.message]), [
    ['database', 'ok', undefined],
    ['cache', 'error', 'cache unavailable'],
    ['transport', 'error', 'transport unavailable']
  ]);
  assert.ok(report.checks.every(check => Number.isFinite(check.durationMs) && check.durationMs >= 0));
});

test('stale disposers cannot remove a newer check registered under the same name', async () => {
  const registry = new HealthRegistry();
  let calls = 0;
  const disposeOld = registry.register('database', () => { calls += 100; });
  registry.register('database', () => { calls += 1; });

  assert.equal(disposeOld(), false);
  const report = await registry.run();
  assert.equal(calls, 1);
  assert.equal(report.checks.length, 1);
  assert.equal(report.checks[0].status, 'ok');
});

test('current disposer removes only its registration and is idempotent', async () => {
  const registry = new HealthRegistry();
  const dispose = registry.register('cache', () => true);
  assert.equal(dispose(), true);
  assert.equal(dispose(), false);
  assert.deepEqual((await registry.run()).checks, []);
});

test('health check timeout is bounded and reported as a degraded result', async () => {
  const registry = new HealthRegistry({ timeoutMs: 100 });
  registry.register('stalled', () => new Promise(() => {}));

  const report = await registry.run();
  assert.equal(report.status, 'degraded');
  assert.equal(report.checks[0].status, 'error');
  assert.match(report.checks[0].message, /timed out after 100ms/);
});

test('invalid timeout values fall back instead of scheduling an unbounded timer', () => {
  const registry = new HealthRegistry({ timeoutMs: Number.POSITIVE_INFINITY });
  assert.equal(registry.timeoutMs, 8000);
  assert.equal(new HealthRegistry({ timeoutMs: -5 }).timeoutMs, 100);
  assert.equal(new HealthRegistry({ timeoutMs: 0 }).timeoutMs, 8000);
});

test('registration validates names and callbacks', () => {
  const registry = new HealthRegistry();
  assert.throws(() => registry.register('', () => {}), /requires a name and function/);
  assert.throws(() => registry.register('database', null), /requires a name and function/);
});
